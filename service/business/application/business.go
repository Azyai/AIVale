// Package application owns the internal workspace business collaboration rules.
package application

import (
	"context"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

type Task struct {
	ID                    int64  `json:"id,string"`
	WorkspaceID           int64  `json:"workspace_id,string"`
	CreatorUserID         int64  `json:"creator_user_id,string"`
	AssigneeUserID        *int64 `json:"assignee_user_id,string"`
	Kind                  string `json:"kind"`
	Title                 string `json:"title"`
	Description           string `json:"description"`
	AcceptanceCriteria    string `json:"acceptance_criteria"`
	RewardNote            string `json:"reward_note"`
	CancellationReason    string `json:"cancellation_reason"`
	DeadlineAt            int64  `json:"deadline_at"`
	ApplicationDeadlineAt int64  `json:"application_deadline_at"`
	Status                string `json:"status"`
	Revision              int64  `json:"revision"`
	CreatedAt             int64  `json:"created_at"`
	UpdatedAt             int64  `json:"updated_at"`
}
type Application struct {
	ID        int64  `json:"id,string"`
	TaskID    int64  `json:"task_id,string"`
	UserID    int64  `json:"user_id,string"`
	Note      string `json:"note"`
	Status    string `json:"status"`
	CreatedAt int64  `json:"created_at"`
	UpdatedAt int64  `json:"updated_at"`
}
type Delivery struct {
	ID         int64  `json:"id,string"`
	TaskID     int64  `json:"task_id,string"`
	UserID     int64  `json:"user_id,string"`
	Version    int64  `json:"version"`
	Content    string `json:"content"`
	RunID      *int64 `json:"run_id,string"`
	ReviewNote string `json:"review_note"`
	Status     string `json:"status"`
	CreatedAt  int64  `json:"created_at"`
	ReviewedAt int64  `json:"reviewed_at"`
}
type Event struct {
	ID             int64  `json:"id,string"`
	TaskID         int64  `json:"task_id,string"`
	ActorUserID    int64  `json:"actor_user_id,string"`
	Operation      string `json:"operation"`
	PreviousStatus string `json:"previous_status"`
	Status         string `json:"status"`
	Revision       int64  `json:"revision"`
	CreatedAt      int64  `json:"created_at"`
}
type Detail struct {
	Task           Task          `json:"task"`
	Applications   []Application `json:"applications"`
	Deliveries     []Delivery    `json:"deliveries"`
	Events         []Event       `json:"events"`
	AllowedActions []string      `json:"allowed_actions"`
}
type List struct {
	Items    []Task `json:"items"`
	Total    int64  `json:"total"`
	Page     int    `json:"page"`
	PageSize int    `json:"page_size"`
}
type Filter struct {
	Page, PageSize        int
	Q, Status, Kind, Mine string
}
type Command struct {
	WorkspaceID, TaskID       int64
	Operation, Key, RequestID string
	ExpectedRevision          int64  `json:"expected_revision"`
	Kind                      string `json:"kind"`
	Title                     string `json:"title"`
	Description               string `json:"description"`
	AcceptanceCriteria        string `json:"acceptance_criteria"`
	RewardNote                string `json:"reward_note"`
	DeadlineAt                int64  `json:"deadline_at"`
	ApplicationDeadlineAt     int64  `json:"application_deadline_at"`
	Note                      string `json:"note"`
	ApplicationID             int64  `json:"application_id,string"`
	Content                   string `json:"content"`
	RunID                     *int64 `json:"run_id,string"`
	Reason                    string `json:"reason"`
}
type Receipt struct {
	TaskID        int64  `json:"task_id,string"`
	Revision      int64  `json:"revision"`
	Operation     string `json:"operation"`
	ApplicationID *int64 `json:"application_id,string,omitempty"`
	DeliveryID    *int64 `json:"delivery_id,string,omitempty"`
}
type State struct {
	Task                  Task
	Applications          []Application
	Deliveries            []Delivery
	ActorID, Now          int64
	Role, WorkspaceStatus string
	Personal              bool
}
type Mutation struct {
	Task              Task
	Application       *Application
	Delivery          *Delivery
	SelectApplication bool
}
type Repository interface {
	List(context.Context, int64, Filter) (*List, error)
	Detail(context.Context, int64, int64) (*Detail, error)
	Write(context.Context, Command, func(State, Command) (*Mutation, error)) (*Receipt, error)
}
type Service struct{ repository Repository }

func New(repository Repository) *Service { return &Service{repository: repository} }
func (s *Service) List(ctx context.Context, workspaceID int64, filter Filter) (*List, error) {
	if workspaceID <= 0 || filter.Page < 1 || filter.PageSize < 1 || filter.PageSize > 100 || int64(filter.Page) > agenttypes.MaxSafeInteger {
		return nil, invalid("page")
	}
	if !text(filter.Q, 512, false) || utf8.RuneCountInString(filter.Q) > 128 {
		return nil, invalid("q")
	}
	if !slices.Contains([]string{"", "draft", "open", "assigned", "in_progress", "submitted", "accepted", "cancelled"}, filter.Status) {
		return nil, invalid("status")
	}
	if !slices.Contains([]string{"", "task", "bounty"}, filter.Kind) {
		return nil, invalid("kind")
	}
	if !slices.Contains([]string{"all", "created", "assigned", "applied"}, filter.Mine) {
		return nil, invalid("mine")
	}
	return s.repository.List(ctx, workspaceID, filter)
}
func (s *Service) Detail(ctx context.Context, workspaceID, taskID int64) (*Detail, error) {
	if workspaceID <= 0 || taskID <= 0 {
		return nil, invalid("id")
	}
	return s.repository.Detail(ctx, workspaceID, taskID)
}
func (s *Service) Write(ctx context.Context, command Command) (*Receipt, error) {
	command.Title = strings.TrimSpace(command.Title)
	command.Description = strings.TrimSpace(command.Description)
	command.AcceptanceCriteria = strings.TrimSpace(command.AcceptanceCriteria)
	command.Note = strings.TrimSpace(command.Note)
	command.Reason = strings.TrimSpace(command.Reason)
	command.Content = strings.TrimSpace(command.Content)
	if command.WorkspaceID <= 0 || command.Operation != "create" && (command.TaskID <= 0 || command.ExpectedRevision <= 0 || command.ExpectedRevision >= agenttypes.MaxSafeInteger) {
		return nil, invalid("expected_revision")
	}
	if command.Operation == "create" || command.Operation == "edit" {
		if !text(command.Title, 640, true) || utf8.RuneCountInString(command.Title) > 160 {
			return nil, invalid("title")
		}
		if !text(command.Description, 16*1024, true) {
			return nil, invalid("description")
		}
		if !text(command.AcceptanceCriteria, 8*1024, true) {
			return nil, invalid("acceptance_criteria")
		}
		if !text(command.RewardNote, 1024, false) {
			return nil, invalid("reward_note")
		}
		if command.DeadlineAt < 0 || command.ApplicationDeadlineAt < 0 || command.DeadlineAt > agenttypes.MaxSafeInteger || command.ApplicationDeadlineAt > agenttypes.MaxSafeInteger {
			return nil, invalid("deadline_at")
		}
	}
	if command.Operation == "create" && !slices.Contains([]string{"task", "bounty"}, command.Kind) {
		return nil, invalid("kind")
	}
	if !text(command.Note, 2048, false) {
		return nil, invalid("note")
	}
	if command.Operation == "deliver" && !text(command.Content, 32*1024, true) {
		return nil, invalid("content")
	}
	if (command.Operation == "reject" || command.Operation == "cancel") && !text(command.Reason, 2048, true) {
		return nil, invalid("reason")
	}
	if command.RunID != nil && *command.RunID <= 0 {
		return nil, invalid("run_id")
	}
	return s.repository.Write(ctx, command, Decide)
}
func text(value string, limit int, required bool) bool {
	if !utf8.ValidString(value) || len(value) > limit || required && strings.TrimSpace(value) == "" {
		return false
	}
	for _, r := range value {
		if unicode.IsControl(r) && r != '\n' && r != '\r' && r != '\t' {
			return false
		}
	}
	return true
}
func invalid(field string) error {
	return agenttypes.NewInvalidArgument(field, "The field is missing or outside its allowed range")
}
func denied() error   { return agenttypes.NewError(agenttypes.PermissionDenied, nil) }
func conflict() error { return agenttypes.NewError(agenttypes.InvalidState, nil) }

// AllowedActions is a convenience projection; Decide always checks again in the transaction.
func AllowedActions(s State) []string {
	actions := make([]string, 0)
	if s.WorkspaceStatus != "active" || !slices.Contains([]string{"admin", "developer", "operator"}, s.Role) {
		return actions
	}
	t := s.Task
	owner := t.CreatorUserID == s.ActorID
	assignee := t.AssigneeUserID != nil && *t.AssigneeUserID == s.ActorID
	overdue := t.DeadlineAt > 0 && t.DeadlineAt <= s.Now
	if owner && t.Status == "draft" {
		actions = append(actions, "edit")
		if !overdue && (t.Kind != "bounty" || t.ApplicationDeadlineAt > s.Now) {
			actions = append(actions, "publish")
		}
	}
	if t.Status == "open" && t.Kind == "bounty" && !owner && !s.Personal {
		active := slices.ContainsFunc(s.Applications, func(a Application) bool { return a.UserID == s.ActorID && a.Status == "active" })
		if active {
			actions = append(actions, "withdraw")
		} else if !overdue && t.ApplicationDeadlineAt > s.Now {
			actions = append(actions, "apply")
		}
	}
	if owner && t.Status == "open" && t.Kind == "bounty" && !overdue {
		actions = append(actions, "assign")
	}
	if !overdue && (t.Status == "assigned" && assignee || t.Status == "open" && t.Kind == "task" && owner) {
		actions = append(actions, "start")
	}
	if t.Status == "in_progress" && assignee {
		actions = append(actions, "deliver")
	}
	if t.Status == "submitted" && owner {
		actions = append(actions, "reject", "accept")
	}
	if owner && t.Status != "accepted" && t.Status != "cancelled" {
		actions = append(actions, "cancel")
	}
	return actions
}

// Decide changes only business collaboration; it never dispatches or settles a Run.
func Decide(s State, c Command) (*Mutation, error) {
	if s.WorkspaceStatus != "active" || !slices.Contains([]string{"admin", "developer", "operator"}, s.Role) {
		return nil, denied()
	}
	if c.Operation == "create" {
		if c.Kind == "bounty" && s.Personal {
			return nil, denied()
		}
		s.Task = Task{WorkspaceID: c.WorkspaceID, CreatorUserID: s.ActorID, Kind: c.Kind, Status: "draft", Revision: 0, CreatedAt: s.Now}
	} else {
		if s.Task.Revision != c.ExpectedRevision {
			return nil, agenttypes.NewError(agenttypes.DraftRevisionConflict, nil)
		}
		if !slices.Contains(AllowedActions(s), c.Operation) {
			return nil, conflict()
		}
	}
	t := s.Task
	m := &Mutation{Task: t}
	if c.Operation == "create" || c.Operation == "edit" {
		if c.DeadlineAt > 0 && c.DeadlineAt <= s.Now || c.ApplicationDeadlineAt > 0 && c.ApplicationDeadlineAt <= s.Now || c.DeadlineAt > 0 && c.ApplicationDeadlineAt > c.DeadlineAt {
			return nil, invalid("deadline_at")
		}
		if t.Kind == "task" && c.ApplicationDeadlineAt != 0 {
			return nil, invalid("application_deadline_at")
		}
		t.Title, t.Description, t.AcceptanceCriteria, t.RewardNote = c.Title, c.Description, c.AcceptanceCriteria, c.RewardNote
		t.DeadlineAt, t.ApplicationDeadlineAt = c.DeadlineAt, c.ApplicationDeadlineAt
	}
	switch c.Operation {
	case "create", "edit":
	case "publish":
		t.Status = "open"
	case "apply":
		if len(s.Applications) >= 200 && !slices.ContainsFunc(s.Applications, func(a Application) bool { return a.UserID == s.ActorID }) {
			return nil, agenttypes.NewError(agenttypes.ConcurrencyLimit, nil)
		}
		a := Application{TaskID: t.ID, UserID: s.ActorID, CreatedAt: s.Now}
		for _, current := range s.Applications {
			if current.UserID == s.ActorID {
				a = current
				break
			}
		}
		a.Note, a.Status, a.UpdatedAt = c.Note, "active", s.Now
		m.Application = &a
	case "withdraw":
		for _, a := range s.Applications {
			if a.UserID == s.ActorID && a.Status == "active" {
				a.Status, a.UpdatedAt = "withdrawn", s.Now
				m.Application = &a
				break
			}
		}
	case "assign":
		for _, a := range s.Applications {
			if a.ID == c.ApplicationID && a.Status == "active" {
				a.Status, a.UpdatedAt = "selected", s.Now
				m.Application = &a
				t.AssigneeUserID = &a.UserID
				break
			}
		}
		if m.Application == nil {
			return nil, conflict()
		}
		m.SelectApplication = true
		t.Status = "assigned"
	case "start":
		if t.AssigneeUserID == nil {
			id := s.ActorID
			t.AssigneeUserID = &id
		}
		t.Status = "in_progress"
	case "deliver":
		if len(s.Deliveries) >= 50 {
			return nil, agenttypes.NewError(agenttypes.ConcurrencyLimit, nil)
		}
		m.Delivery = &Delivery{TaskID: t.ID, UserID: s.ActorID, Version: int64(len(s.Deliveries) + 1), Content: c.Content, RunID: c.RunID, Status: "submitted", CreatedAt: s.Now}
		t.Status = "submitted"
	case "reject", "accept":
		for _, d := range s.Deliveries {
			if d.Status == "submitted" {
				d.Status = "accepted"
				if c.Operation == "reject" {
					d.Status = "rejected"
				}
				d.ReviewNote, d.ReviewedAt = c.Reason, s.Now
				m.Delivery = &d
				break
			}
		}
		if m.Delivery == nil {
			return nil, conflict()
		}
		t.Status = "accepted"
		if c.Operation == "reject" {
			t.Status = "in_progress"
		}
	case "cancel":
		t.Status = "cancelled"
		t.CancellationReason = c.Reason
	default:
		return nil, invalid("operation")
	}
	t.Revision++
	t.UpdatedAt = s.Now
	m.Task = t
	return m, nil
}
