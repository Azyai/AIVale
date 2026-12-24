package openai

import (
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

// A single owner serializes both directions, the amount reserved and the
// final snapshot. Socket readers never touch usage or the billing session.
func sharedRealtimeUsage(c *gin.Context, info *relaycommon.RelayInfo) (result *dto.RealtimeUsage) {
	type frame struct {
		client bool
		body   []byte
		err    error
	}
	frames := make(chan frame)
	done := make(chan struct{})
	defer close(done)
	read := func(conn *websocket.Conn, client bool) {
		for {
			_, data, err := conn.ReadMessage()
			select {
			case <-done:
				return
			case frames <- frame{client, data, err}:
			}
			if err != nil {
				return
			}
		}
	}
	go read(info.ClientWs, true)
	go read(info.TargetWs, false)

	var completed, local dto.RealtimeUsage
	seen := make(map[string]struct{})
	var pending, audioPending bool
	var activeID string
	defer func() {
		if pending || audioPending {
			// A socket error, partial write or malformed terminal event is
			// not evidence that the provider did not charge this session.
			service.HoldSharedRealtime(info)
			result = nil
		}
	}()
	for {
		var f frame
		select {
		case <-c.Request.Context().Done():
			return &completed
		case f = <-frames:
		}
		var event dto.RealtimeEvent
		if f.err != nil || common.Unmarshal(f.body, &event) != nil {
			return &completed
		}
		target := info.ClientWs
		if f.client {
			target = info.TargetWs
			if event.Type == dto.RealtimeEventTypeSessionUpdate && event.Session != nil && event.Session.Tools != nil {
				info.RealtimeTools = event.Session.Tools
			}
		} else if event.Type == dto.RealtimeEventTypeSessionCreated || event.Type == dto.RealtimeEventTypeSessionUpdated {
			if event.Session != nil {
				info.InputAudioFormat = common.GetStringIfEmpty(event.Session.InputAudioFormat, info.InputAudioFormat)
				info.OutputAudioFormat = common.GetStringIfEmpty(event.Session.OutputAudioFormat, info.OutputAudioFormat)
			}
		}

		create := f.client && event.Type == dto.RealtimeEventTypeResponseCreate
		audio := f.client && (event.Type == dto.RealtimeEventInputAudioBufferAppend || event.Type == "input_audio_buffer.commit")
		if create && pending {
			// Do not admit overlapping turns against the same headroom.
			return &completed
		}
		finished := !f.client && event.Type == dto.RealtimeEventTypeResponseDone
		if !f.client && strings.HasPrefix(event.Type, "response.") {
			// Voice activity detection can start a turn without response.create.
			var identity struct {
				ResponseID string `json:"response_id"`
				Response struct {
					ID string `json:"id"`
				} `json:"response"`
			}
			if common.Unmarshal(f.body, &identity) != nil {
				pending = true
				return &completed
			}
			id := identity.Response.ID
			if id == "" {
				id = identity.ResponseID
			}
			if _, duplicate := seen[id]; duplicate {
				continue
			}
			if !pending {
				pending, audioPending = true, false
			}
			if id != "" && activeID != "" && activeID != id ||
				identity.ResponseID != "" && id != identity.ResponseID ||
				id == "" && (finished || event.Type == "response.created") {
				return &completed
			}
			if id != "" {
				activeID = id
			}
		}
		next := local
		if finished {
			// Never settle this turn using only local input or partial output.
			if event.Response == nil || event.Response.Usage == nil {
				return &completed
			}
			next = *event.Response.Usage
			if next.TotalTokens <= 0 || next.TotalTokens-next.InputTokens != next.OutputTokens ||
				!info.PriceData.UsePrice && (next.InputTokens-next.InputTokenDetails.AudioTokens != next.InputTokenDetails.TextTokens ||
					next.OutputTokens-next.OutputTokenDetails.AudioTokens != next.OutputTokenDetails.TextTokens) {
				return &completed
			}
		} else {
			text, audio, err := service.CountTokenRealtime(info, event, info.UpstreamModelName)
			if err != nil || text < 0 || audio < 0 || audio > common.MaxQuota || text > common.MaxQuota-audio {
				return &completed
			}
			add := dto.RealtimeUsage{TotalTokens: text + audio}
			if f.client {
				add.InputTokens = add.TotalTokens
				add.InputTokenDetails.TextTokens, add.InputTokenDetails.AudioTokens = text, audio
			} else {
				add.OutputTokens = add.TotalTokens
				add.OutputTokenDetails.TextTokens, add.OutputTokenDetails.AudioTokens = text, audio
			}
			if !addRealtimeUsage(&next, add) {
				return &completed
			}
		}
		candidate := completed
		if !addRealtimeUsage(&candidate, next) {
			return &completed
		}
		var previous *dto.RealtimeUsage
		if create || audio && !audioPending {
			previous = &completed
		}
		if finished {
			// Confirmed usage remains payable even if the top-up or client
			// write fails. Duplicate terminal frames cannot close a later turn.
			seen[activeID] = struct{}{}
			pending, activeID = false, ""
			completed = candidate
		}
		if candidate.TotalTokens != 0 || previous != nil {
			if err := service.ReserveSharedRealtime(info, &candidate, previous); err != nil {
				logger.LogWarn(c, "realtime session stopped at reservation boundary")
				if finished && info.QuotaClamp != nil {
					pending = true
				}
				return &completed
			}
		}
		if err := target.SetWriteDeadline(time.Now().Add(30 * time.Second)); err != nil {
			return &completed
		}
		if create {
			pending, audioPending = true, false
		} else if audio {
			audioPending = true
		}
		if err := target.WriteMessage(websocket.TextMessage, f.body); err != nil {
			return &completed
		}
		local = next
		if finished {
			info.IsFirstRequest = false
			local = dto.RealtimeUsage{}
		}
	}
}

// Validate individual and accumulated counters before using them for the
// request's existing pricing calculation. Both values here are copies.
func addRealtimeUsage(dst *dto.RealtimeUsage, src dto.RealtimeUsage) bool {
	for _, item := range []struct {
		field *int
		n     int
	}{
		{&dst.TotalTokens, src.TotalTokens},
		{&dst.InputTokens, src.InputTokens},
		{&dst.OutputTokens, src.OutputTokens},
		{&dst.InputTokenDetails.CachedTokens, src.InputTokenDetails.CachedTokens},
		{&dst.InputTokenDetails.AudioTokens, src.InputTokenDetails.AudioTokens},
		{&dst.InputTokenDetails.TextTokens, src.InputTokenDetails.TextTokens},
		{&dst.OutputTokenDetails.AudioTokens, src.OutputTokenDetails.AudioTokens},
		{&dst.OutputTokenDetails.TextTokens, src.OutputTokenDetails.TextTokens},
	} {
		if item.n < 0 || item.n > common.MaxQuota || *item.field > common.MaxQuota-item.n {
			return false
		}
		*item.field += item.n
	}
	return true
}
