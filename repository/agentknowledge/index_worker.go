package agentknowledge

import (
	"context"
	"errors"
	"strconv"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service/agentknowledge/application"
	"github.com/QuantumNous/new-api/service/agentknowledge/retrieval"
	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var errIndexLeaseLost = errors.New("knowledge index lease lost")
var errIndexSuperseded = errors.New("knowledge document revision superseded")

type indexRoute struct {
	profile   string
	queue     string
	candidate bool
}

func indexRoutes(ctx context.Context, db *gorm.DB) ([]indexRoute, error) {
	if db == nil {
		return nil, errors.New("knowledge index database unavailable")
	}
	state, err := model.ReadKnowledgeGenerationState(ctx, db.Session(&gorm.Session{Logger: logger.Discard}))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return []indexRoute{{}}, nil
	}
	if err != nil {
		return nil, err
	}
	seen := make(map[string]bool, 3)
	var routes []indexRoute
	for _, id := range []string{state.ActiveProfile, state.CandidateProfile, state.PreviousProfile} {
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		// Leave a profile's jobs for a worker that actually has its local
		// credentials, rather than backing off jobs a healthy peer can run.
		if retrieval.CheckProfile(id) == nil {
			routes = append(routes, indexRoute{profile: id, queue: state.QueueProfile(id), candidate: id == state.CandidateProfile})
		}
	}
	return routes, nil
}

// RunIndexWorker polls the durable primary-database outbox independently of
// Agent text execution. Separate lanes prevent a candidate outage from blocking
// current and rollback index writes.
func RunIndexWorker(ctx context.Context, db *gorm.DB) error {
	if !retrieval.Enabled() {
		return nil
	}
	if db == nil {
		return errors.New("knowledge index database unavailable")
	}
	var group sync.WaitGroup
	// Each slot observes the current SQL selector again after every claim.
	for slot := range 3 {
		group.Go(func() { runIndexLane(ctx, db, slot) })
	}
	group.Wait()
	return nil
}

func runIndexLane(ctx context.Context, db *gorm.DB, slot int) {
	var nextBackfill, nextLog time.Time
	var lastRoute indexRoute
	for ctx.Err() == nil {
		now := time.Now()
		routes, err := indexRoutes(ctx, db)
		var worked bool
		var workErr error
		var candidate bool
		if err == nil && slot < len(routes) {
			route := routes[slot]
			candidate = route.candidate
			if route != lastRoute {
				lastRoute = route
				nextBackfill = time.Time{}
			}
			if !now.Before(nextBackfill) {
				var n int
				n, err = backfillIndexProfile(ctx, db, route.queue, 32)
				if n < 32 || err != nil {
					nextBackfill = now.Add(30 * time.Second)
				}
			}
			// A temporarily failing scan must not starve committed outbox jobs.
			worked, workErr = processProfileIndexJob(ctx, db, route)
		}
		if (err != nil || workErr != nil) && ctx.Err() == nil && !now.Before(nextLog) {
			common.SysError("Knowledge index worker has pending retries")
			nextLog = now.Add(time.Minute)
		}
		if worked && workErr == nil && !candidate {
			continue
		}
		delay := time.Second
		if worked && workErr == nil {
			delay = 250 * time.Millisecond
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
		case <-timer.C:
		}
	}
}

// TickIndexWorker performs one bounded backfill pass and at most one claimed
// mutation. Errors leave a retry receipt or an expiring lease for a successor.
func TickIndexWorker(ctx context.Context, db *gorm.DB) (bool, error) {
	if !retrieval.Enabled() {
		return false, nil
	}
	routes, err := indexRoutes(ctx, db)
	if err != nil {
		return false, err
	}
	var didWork bool
	for _, route := range routes {
		_, fillErr := backfillIndexProfile(ctx, db, route.queue, 32)
		worked, workErr := processProfileIndexJob(ctx, db, route)
		didWork = didWork || worked
		err = errors.Join(err, fillErr, workErr)
	}
	return didWork, err
}

func processProfileIndexJob(ctx context.Context, db *gorm.DB, route indexRoute) (bool, error) {
	if db == nil {
		return false, errors.New("knowledge index database unavailable")
	}
	db = db.Session(&gorm.Session{Logger: logger.Discard})
	now := time.Now()
	// Leave a full transport timeout between the execution deadline and lease
	// takeover; stale ownership is also checked immediately before every write.
	job, err := model.ClaimKnowledgeIndexJobForProfile(ctx, db, route.queue, now, 4*time.Minute)
	if err != nil || job == nil {
		return false, err
	}
	workCtx, cancel := context.WithDeadline(ctx, now.Add(2*time.Minute))
	code, err := applyIndexJob(workCtx, db, job, route.profile)
	cancel()
	// The caller may have shut down while a remote mutation was in flight.
	// Use a bounded independent context to persist the outcome if still owned.
	finishCtx, end := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer end()
	owned, finishErr := model.FinishKnowledgeIndexJob(finishCtx, db, job, time.Now(), code)
	if finishErr != nil {
		return true, finishErr
	}
	if !owned {
		return true, errIndexLeaseLost
	}
	return true, err
}

func applyIndexJob(ctx context.Context, db *gorm.DB, job *model.AgentKnowledgeIndexJob, profile string) (string, error) {
	ids, err := job.ChunkIDs()
	if err != nil {
		return "invalid_job", err
	}
	if job.Operation == model.KnowledgeIndexUpsert {
		if profile == "" {
			return upsertIndexRevision(ctx, db, job, retrieval.Index)
		}
		return upsertIndexRevision(ctx, db, job, func(ctx context.Context, workspaceID int64, chunks []agenttypes.KnowledgeChunk, guard func(context.Context) error) error {
			return retrieval.IndexProfile(ctx, profile, workspaceID, chunks, guard)
		})
	}
	scope := db.WithContext(ctx).Where("workspace_id = ? AND team_id = ?", job.WorkspaceID, job.TeamID)
	switch job.Operation {
	case model.KnowledgeIndexDeleteChunks:
		// A repair job may include IDs which were still current at the time of
		// dispatch. Never erase a live replacement or a currently valid chunk.
		var liveIDs []int64
		if err := scope.Model(&model.AgentKnowledgeChunk{}).Where("knowledge_base_id = ? AND document_id = ? AND id IN ?", job.KnowledgeBaseID, job.DocumentID, ids).Pluck("id", &liveIDs).Error; err != nil {
			return "source_unavailable", err
		}
		live := make(map[int64]bool, len(liveIDs))
		for _, id := range liveIDs {
			live[id] = true
		}
		retired := ids[:0]
		for _, id := range ids {
			if !live[id] {
				retired = append(retired, id)
			}
		}
		ids = retired
		if len(ids) == 0 {
			return "", nil
		}
	case model.KnowledgeIndexDeleteBase, model.KnowledgeIndexDeleteDocument:
		var n int64
		if job.Operation == model.KnowledgeIndexDeleteBase {
			err = scope.Model(&model.AgentKnowledgeBase{}).Where("id = ?", job.KnowledgeBaseID).Count(&n).Error
		} else {
			err = scope.Model(&model.AgentKnowledgeDocument{}).Where("knowledge_base_id = ? AND id = ?", job.KnowledgeBaseID, job.DocumentID).Count(&n).Error
		}
		if err != nil {
			return "source_unavailable", err
		}
		if n > 0 {
			return "", nil
		}
	default:
		return "invalid_job", errors.New("unknown knowledge index job")
	}
	owned, err := model.OwnsKnowledgeIndexJob(ctx, db, job, time.Now())
	if err != nil {
		return "source_unavailable", err
	}
	if !owned {
		return "index_error", errIndexLeaseLost
	}
	if profile == "" {
		err = retrieval.Delete(ctx, job.WorkspaceID, job.KnowledgeBaseID, job.DocumentID, ids)
	} else {
		err = retrieval.DeleteProfile(ctx, profile, job.WorkspaceID, job.KnowledgeBaseID, job.DocumentID, ids)
	}
	if err != nil {
		return "vector_index_unavailable", err
	}
	return "", nil
}

func upsertIndexRevision(ctx context.Context, db *gorm.DB, job *model.AgentKnowledgeIndexJob, index func(context.Context, int64, []agenttypes.KnowledgeChunk, func(context.Context) error) error) (string, error) {
	// A single joined SELECT gets a consistent revision and its chunk rows,
	// including the parent base scope, without keeping a read transaction open.
	scopeQuery := func(ctx context.Context) *gorm.DB {
		return db.WithContext(ctx).Table("ag_knowledge_documents AS d").
			Joins("JOIN ag_knowledge_bases AS b ON b.id=d.knowledge_base_id AND b.workspace_id=d.workspace_id AND b.team_id=d.team_id").
			Where("d.workspace_id=? AND d.team_id=? AND d.knowledge_base_id=? AND d.id=? AND d.revision=?", job.WorkspaceID, job.TeamID, job.KnowledgeBaseID, job.DocumentID, job.Revision)
	}
	var rows []struct {
		ID                            int64
		Heading, Content, ContentHash string
	}
	err := scopeQuery(ctx).Select("c.id,c.heading,c.content,c.content_hash").
		Joins("JOIN ag_knowledge_chunks AS c ON c.document_id=d.id AND c.workspace_id=d.workspace_id AND c.team_id=d.team_id AND c.knowledge_base_id=d.knowledge_base_id").
		Order("c.id").Limit(application.MaxDocumentChunks + 1).Find(&rows).Error
	if err != nil {
		return "source_unavailable", err
	}
	if len(rows) == 0 {
		return "", nil
	}
	if len(rows) > application.MaxDocumentChunks {
		return "invalid_job", errors.New("knowledge document exceeds index chunk limit")
	}
	chunks := make([]agenttypes.KnowledgeChunk, len(rows))
	ids := make([]int64, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
		chunks[i] = agenttypes.KnowledgeChunk{ID: strconv.FormatInt(row.ID, 10), DocumentID: strconv.FormatInt(job.DocumentID, 10), KnowledgeBaseID: strconv.FormatInt(job.KnowledgeBaseID, 10), Heading: row.Heading, Content: row.Content, ContentHash: row.ContentHash}
	}
	repairRegistered := false
	beforeWrite := func(callCtx context.Context) error {
		owned, err := model.OwnsKnowledgeIndexJob(callCtx, db, job, time.Now())
		if err != nil {
			return err
		}
		if !owned {
			return errIndexLeaseLost
		}
		var current int64
		if err = scopeQuery(callCtx).Count(&current).Error; err != nil {
			return err
		}
		if current == 0 {
			return errIndexSuperseded
		}
		if !repairRegistered {
			// Record the entire immutable set before issuing the first external
			// write. A crash after dispatch cannot lose the cleanup intention.
			if err = model.EnqueueKnowledgeIndexRepair(db.WithContext(callCtx), job, ids); err != nil {
				return err
			}
			repairRegistered = true
		}
		return nil
	}
	indexErr := index(ctx, job.WorkspaceID, chunks, beforeWrite)
	if repairRegistered {
		// If this process resumed late, its pre-dispatch repair may already
		// have finished. Append a second, ordered repair after ambiguous writes.
		checkCtx, end := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer end()
		owned, err := model.OwnsKnowledgeIndexJob(checkCtx, db, job, time.Now())
		if err != nil || !owned || indexErr != nil {
			if err = model.EnqueueLateKnowledgeIndexRepair(db.WithContext(checkCtx), job, ids); err != nil {
				return "source_unavailable", err
			}
		}
	}
	if errors.Is(indexErr, errIndexSuperseded) {
		return "", nil
	}
	if indexErr != nil {
		return "index_error", indexErr
	}
	return "", nil
}
