package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"

	"github.com/bytedance/gopkg/util/gopool"
	"github.com/gin-gonic/gin"
)

// ---------------------------------------------------------------------------
// BillingSession — 统一计费会话
// ---------------------------------------------------------------------------

// BillingSession 封装单次请求的预扣费/结算/退款生命周期。
// 实现 relaycommon.BillingSettler 接口。
type BillingSession struct {
	relayInfo        *relaycommon.RelayInfo
	funding          FundingSource
	preConsumedQuota int   // 实际预扣额度（信任用户可能为 0）
	tokenConsumed    int   // 令牌额度实际扣减量
	extraReserved    int   // 发送前补充预扣的额度（订阅退款时需要单独回滚）
	trusted          bool  // 是否命中信任额度旁路
	teamQuota        int64 // 团队钱包余额（仅 team_wallet 资金来源使用，用于信任旁路判断）
	fundingSettled   bool  // funding.Settle 已成功，资金来源已提交
	tokenSettled     bool  // Token adjustment completed (including exact pre-consume).
	settled          bool  // Settle 全部完成（资金 + 令牌）
	refunded         bool  // Refund 已调用
	sharedCharge     *model.ReviewSharedCharge
	sharedHold       bool // Dispatched request with an uncertain outcome.
	mu               sync.Mutex
}

// HoldSharedRealtime leaves the existing durable reservation undecided. A
// connection error must neither release the hold nor settle partial estimates.
func HoldSharedRealtime(info *relaycommon.RelayInfo) {
	s, ok := info.Billing.(*BillingSession)
	if !ok || s.sharedCharge == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.settled && !s.refunded && s.sharedCharge.FinalAction == "" {
		s.sharedHold = true
		common.SysError("shared realtime usage needs inspection: " + s.sharedCharge.ChargeID)
	}
}

// Settle 根据实际消耗额度进行结算。
// 资金来源和令牌额度分两步提交：若资金来源已提交但令牌调整失败，
// 会标记 fundingSettled 防止 Refund 对已提交的资金来源执行退款。
func (s *BillingSession) Settle(actualQuota int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sharedHold {
		return errors.New("shared request requires review")
	}
	if s.settled {
		if s.sharedCharge != nil && s.sharedCharge.FinalQuota != actualQuota {
			return errors.New("shared charge already settled for a different amount")
		}
		return nil
	}
	if r := s.sharedCharge; r != nil {
		if s.refunded || r.FinalAction != "" && r.FinalQuota != actualQuota {
			return errors.New("shared billing decision conflicts with the session")
		}
		// Once settlement is requested, an ambiguous commit is never a
		// reason to let the request's deferred failure path issue a credit.
		r.FinalAction, r.FinalQuota = "settle", actualQuota
		if err := r.Finalize(actualQuota, false); err != nil {
			common.SysError("shared settlement needs inspection: " + r.ChargeID)
			return err
		}
		s.fundingSettled, s.tokenSettled, s.settled = true, true, true
		return nil
	}
	delta := actualQuota - s.preConsumedQuota
	if delta == 0 {
		s.tokenSettled = true
		s.settled = true
		return nil
	}
	// 1) 调整资金来源（仅在尚未提交时执行，防止重复调用）
	if !s.fundingSettled {
		if err := s.funding.Settle(delta); err != nil {
			return err
		}
		s.fundingSettled = true
	}
	// 2) 调整令牌额度
	var tokenErr error
	if !s.relayInfo.IsPlayground && !s.relayInfo.IsAccountWallet {
		if delta > 0 {
			tokenErr = model.DecreaseTokenQuota(s.relayInfo.TokenId, s.relayInfo.TokenKey, delta)
		} else {
			tokenErr = model.IncreaseTokenQuota(s.relayInfo.TokenId, s.relayInfo.TokenKey, -delta)
		}
		if tokenErr != nil {
			// 资金来源已提交，令牌调整失败只能记录日志；标记 settled 防止 Refund 误退资金
			common.SysLog(fmt.Sprintf("error adjusting token quota after funding settled (userId=%d, tokenId=%d, delta=%d): %s",
				s.relayInfo.UserId, s.relayInfo.TokenId, delta, tokenErr.Error()))
		}
	}
	s.tokenSettled = tokenErr == nil
	// 3) 更新 relayInfo 上的订阅 PostDelta（用于日志）
	if s.funding.Source() == BillingSourceSubscription {
		s.relayInfo.SubscriptionPostDelta += int64(delta)
	}
	s.settled = true
	return tokenErr
}

// Refund 退还所有预扣费，幂等安全，异步执行。
func (s *BillingSession) Refund(c *gin.Context) {
	s.mu.Lock()
	if s.settled || s.refunded || !s.needsRefundLocked() {
		s.mu.Unlock()
		return
	}
	s.refunded = true
	if r := s.sharedCharge; r != nil {
		s.mu.Unlock()
		// Persist and apply the refund before returning. The receipt also
		// excludes a credit after a lost task publication acknowledgment.
		if err := r.Finalize(0, true); err != nil {
			common.SysError("shared refund needs inspection: " + r.ChargeID)
		}
		return
	}
	s.mu.Unlock()

	logger.LogInfo(c, fmt.Sprintf("用户 %d 请求失败, 返还预扣费（token_quota=%s, funding=%s）",
		s.relayInfo.UserId,
		logger.FormatQuota(s.tokenConsumed),
		s.funding.Source(),
	))

	// 复制需要的值到闭包中
	tokenId := s.relayInfo.TokenId
	tokenKey := s.relayInfo.TokenKey
	isPlayground := s.relayInfo.IsPlayground
	isAccountWallet := s.relayInfo.IsAccountWallet
	tokenConsumed := s.tokenConsumed
	extraReserved := s.extraReserved
	subscriptionId := s.relayInfo.SubscriptionId
	funding := s.funding

	gopool.Go(func() {
		// 1) 退还资金来源
		if err := funding.Refund(); err != nil {
			common.SysLog("error refunding billing source: " + err.Error())
		}
		if extraReserved > 0 && funding.Source() == BillingSourceSubscription && subscriptionId > 0 {
			if err := model.PostConsumeUserSubscriptionDelta(subscriptionId, -int64(extraReserved)); err != nil {
				common.SysLog("error refunding subscription extra reserved quota: " + err.Error())
			}
		}
		// 2) 退还令牌额度
		if tokenConsumed > 0 && !isPlayground && !isAccountWallet {
			if err := model.IncreaseTokenQuota(tokenId, tokenKey, tokenConsumed); err != nil {
				common.SysLog("error refunding token quota: " + err.Error())
			}
		}
	})
}

// NeedsRefund 返回是否存在需要退还的预扣状态。
func (s *BillingSession) NeedsRefund() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.needsRefundLocked()
}

func (s *BillingSession) needsRefundLocked() bool {
	if s.settled || s.refunded || s.fundingSettled {
		// fundingSettled 时资金来源已提交结算，不能再退预扣费
		return false
	}
	if s.sharedCharge != nil {
		return !s.sharedHold && s.sharedCharge.FinalAction == ""
	}
	if s.tokenConsumed > 0 {
		return true
	}
	if s.relayInfo.IsAccountWallet && s.preConsumedQuota > 0 {
		return true
	}
	// 订阅可能在 tokenConsumed=0 时仍预扣了额度
	if sub, ok := s.funding.(*SubscriptionFunding); ok && sub.preConsumed > 0 {
		return true
	}
	return false
}

// GetPreConsumedQuota 返回实际预扣的额度。
func (s *BillingSession) GetPreConsumedQuota() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.preConsumedQuota
}

func (s *BillingSession) Reserve(targetQuota int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sharedHold {
		return errors.New("shared request requires review")
	}

	imageRequest := false
	if s.relayInfo != nil {
		_, imageRequest = s.relayInfo.Request.(*dto.ImageRequest)
		imageRequest = imageRequest || s.relayInfo.ImageRequestCount > 0
	}
	if s.settled || s.refunded || s.trusted && !imageRequest || targetQuota <= s.preConsumedQuota {
		return nil
	}
	if r := s.sharedCharge; r != nil {
		if r.FinalAction != "" {
			return errors.New("shared charge already finalizing")
		}
		if err := r.ReserveTo(targetQuota); err != nil {
			return err
		}
		s.preConsumedQuota, s.tokenConsumed = targetQuota, targetQuota
		s.syncRelayInfo()
		return nil
	}

	delta := targetQuota - s.preConsumedQuota
	if delta <= 0 {
		return nil
	}

	if err := s.reserveFunding(delta, imageRequest); err != nil {
		return err
	}
	if err := s.reserveToken(delta); err != nil {
		s.rollbackFundingReserve(delta)
		return err
	}

	s.preConsumedQuota += delta
	if !s.relayInfo.IsAccountWallet {
		s.tokenConsumed += delta
	}
	s.extraReserved += delta
	if imageRequest {
		s.trusted = false
	}
	s.syncRelayInfo()
	return nil
}

// ---------------------------------------------------------------------------
// PreConsume — 统一预扣费入口（含信任额度旁路）
// ---------------------------------------------------------------------------

// preConsume 执行预扣费：信任检查 -> 令牌预扣 -> 资金来源预扣。
// 任一步骤失败时原子回滚已完成的步骤。
func (s *BillingSession) preConsume(c *gin.Context, quota int) *types.NewAPIError {
	effectiveQuota := quota

	// ---- 信任额度旁路 ----
	if s.shouldTrust(c) {
		s.trusted = true
		effectiveQuota = 0
		logger.LogInfo(c, fmt.Sprintf("用户 %d 额度充足, 信任且不需要预扣费 (funding=%s)", s.relayInfo.UserId, s.funding.Source()))
	} else if effectiveQuota > 0 {
		logger.LogInfo(c, fmt.Sprintf("用户 %d 需要预扣费 %s (funding=%s)", s.relayInfo.UserId, logger.FormatQuota(effectiveQuota), s.funding.Source()))
	}

	// ---- 1) 预扣令牌额度 ----
	if effectiveQuota > 0 && !s.relayInfo.IsAccountWallet {
		if err := PreConsumeTokenQuota(s.relayInfo, effectiveQuota); err != nil {
			return types.NewErrorWithStatusCode(err, types.ErrorCodePreConsumeTokenQuotaFailed, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		s.tokenConsumed = effectiveQuota
	}

	// ---- 2) 预扣资金来源 ----
	if err := s.funding.PreConsume(effectiveQuota); err != nil {
		// 预扣费失败，回滚令牌额度
		if s.tokenConsumed > 0 && !s.relayInfo.IsPlayground && !s.relayInfo.IsAccountWallet {
			if rollbackErr := model.IncreaseTokenQuota(s.relayInfo.TokenId, s.relayInfo.TokenKey, s.tokenConsumed); rollbackErr != nil {
				common.SysLog(fmt.Sprintf("error rolling back token quota (userId=%d, tokenId=%d, amount=%d, fundingErr=%s): %s",
					s.relayInfo.UserId, s.relayInfo.TokenId, s.tokenConsumed, err.Error(), rollbackErr.Error()))
			}
			s.tokenConsumed = 0
		}
		// TODO: model 层应定义哨兵错误（如 ErrNoActiveSubscription），用 errors.Is 替代字符串匹配
		if errors.Is(err, ErrInsufficientWalletQuota) {
			userQuota, quotaErr := model.GetUserQuota(s.relayInfo.UserId, false)
			if quotaErr != nil {
				userQuota = 0
			}
			return types.NewErrorWithStatusCode(
				fmt.Errorf("用户额度不足, 剩余额度: %s", logger.FormatQuota(userQuota)),
				types.ErrorCodeInsufficientUserQuota, http.StatusForbidden,
				types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if errors.Is(err, ErrInsufficientTeamQuota) {
			return types.NewErrorWithStatusCode(
				fmt.Errorf("团队钱包余额不足，请联系团队管理员充值"),
				types.ErrorCodeInsufficientUserQuota, http.StatusForbidden,
				types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		errMsg := err.Error()
		if strings.Contains(errMsg, "no active subscription") || strings.Contains(errMsg, "subscription quota insufficient") {
			return types.NewErrorWithStatusCode(fmt.Errorf("订阅额度不足或未配置订阅: %s", errMsg), types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
	}

	s.preConsumedQuota = effectiveQuota

	// ---- 同步 RelayInfo 兼容字段 ----
	s.syncRelayInfo()

	return nil
}

func (s *BillingSession) reserveFunding(delta int, requireAvailableQuota bool) error {
	switch funding := s.funding.(type) {
	case *WalletFunding:
		if requireAvailableQuota {
			// Image quantity is known before submission, including retries and
			// overrides. Reserve atomically instead of admitting wallet debt.
			if err := funding.PreConsume(delta); err != nil {
				if errors.Is(err, ErrInsufficientWalletQuota) {
					return types.NewErrorWithStatusCode(err, types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
				}
				return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
			}
			return nil
		}
		// 与结算补扣（SettleBilling 正差额 → WalletFunding.Settle）语义一致：
		// 全额无条件扣减，余额不足的部分记为欠费（余额可为负），不中断请求，
		// 保证日志记录的预扣额度与用户余额的实际变动始终对账一致。
		// DecreaseUserQuota 仅在数据库错误时失败。
		if err := model.DecreaseUserQuota(funding.userId, delta, false); err != nil {
			return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
		}
		funding.consumed += delta
		return nil
	case *TeamWalletFunding:
		if requireAvailableQuota {
			if err := funding.PreConsume(delta); err != nil {
				if errors.Is(err, ErrInsufficientTeamQuota) {
					return types.NewErrorWithStatusCode(err, types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
				}
				return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
			}
			return nil
		}
		// 团队钱包与个人钱包语义一致：非图像请求允许负余额（团队欠费）。
		if err := model.DecreaseTeamQuota(funding.teamId, delta); err != nil {
			return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
		}
		funding.consumed += delta
		return nil
	case *SubscriptionFunding:
		if err := model.PostConsumeUserSubscriptionDelta(funding.subscriptionId, int64(delta)); err != nil {
			return types.NewErrorWithStatusCode(
				fmt.Errorf("订阅额度不足或未配置订阅: %s", err.Error()),
				types.ErrorCodeInsufficientUserQuota,
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
				types.ErrOptionWithNoRecordErrorLog(),
			)
		}
		return nil
	default:
		return types.NewError(fmt.Errorf("unsupported funding source: %s", s.funding.Source()), types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
	}
}

func (s *BillingSession) rollbackFundingReserve(delta int) {
	switch funding := s.funding.(type) {
	case *WalletFunding:
		if err := model.IncreaseUserQuota(funding.userId, delta, false); err != nil {
			common.SysLog("error rolling back wallet funding reserve: " + err.Error())
		} else {
			funding.consumed -= delta
		}
	case *TeamWalletFunding:
		if err := model.IncreaseTeamQuota(funding.teamId, int64(delta)); err != nil {
			common.SysLog("error rolling back team wallet funding reserve: " + err.Error())
		} else {
			funding.consumed -= delta
		}
	case *SubscriptionFunding:
		if err := model.PostConsumeUserSubscriptionDelta(funding.subscriptionId, -int64(delta)); err != nil {
			common.SysLog("error rolling back subscription funding reserve: " + err.Error())
		}
	}
}

func (s *BillingSession) reserveToken(delta int) error {
	if delta <= 0 || s.relayInfo.IsPlayground || s.relayInfo.IsAccountWallet {
		return nil
	}
	if err := PreConsumeTokenQuota(s.relayInfo, delta); err != nil {
		return types.NewErrorWithStatusCode(err, types.ErrorCodePreConsumeTokenQuotaFailed, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
	}
	return nil
}

// Wallet reservations must remain visible to concurrent balance transfers.
func (s *BillingSession) shouldTrust(c *gin.Context) bool { return false }

// syncRelayInfo 将 BillingSession 的状态同步到 RelayInfo 的兼容字段上。
func (s *BillingSession) syncRelayInfo() {
	info := s.relayInfo
	info.FinalPreConsumedQuota = s.preConsumedQuota
	info.BillingSource = s.funding.Source()

	if sub, ok := s.funding.(*SubscriptionFunding); ok {
		info.SubscriptionId = sub.subscriptionId
		info.SubscriptionPreConsumed = sub.preConsumed + int64(s.extraReserved)
		info.SubscriptionPostDelta = 0
		info.SubscriptionAmountTotal = sub.AmountTotal
		info.SubscriptionAmountUsedAfterPreConsume = sub.AmountUsedAfter + int64(s.extraReserved)
		info.SubscriptionPlanId = sub.PlanId
		info.SubscriptionPlanTitle = sub.PlanTitle
	} else {
		info.SubscriptionId = 0
		info.SubscriptionPreConsumed = 0
	}
}

// ---------------------------------------------------------------------------
// NewBillingSession 工厂 — 统一个人钱包按量计费
// ---------------------------------------------------------------------------

// NewBillingSession charges the authenticated request user's personal wallet.
// Team membership scopes resources and tokens, never the funding account.
func NewBillingSession(c *gin.Context, relayInfo *relaycommon.RelayInfo, preConsumedQuota int) (*BillingSession, *types.NewAPIError) {
	if relayInfo == nil {
		return nil, types.NewError(fmt.Errorf("relayInfo is nil"), types.ErrorCodeInvalidRequest, types.ErrOptionWithSkipRetry())
	}
	relayInfo.UserSetting.BillingPreference = "wallet_only"
	userQuota, err := model.GetUserQuota(relayInfo.UserId, true)
	if err != nil {
		return nil, types.NewError(err, types.ErrorCodeQueryDataError, types.ErrOptionWithSkipRetry())
	}
	if userQuota <= 0 || userQuota < preConsumedQuota {
		return nil, types.NewErrorWithStatusCode(fmt.Errorf("个人钱包余额不足，剩余 %s，需要预扣 %s", logger.FormatQuota(userQuota), logger.FormatQuota(preConsumedQuota)), types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
	}
	relayInfo.UserQuota = userQuota
	session := &BillingSession{relayInfo: relayInfo, funding: &WalletFunding{userId: relayInfo.UserId}}
	// Playground's synthetic token has ID zero. A path prefix alone must
	// never exempt an authenticated, enrolled Key from its spending limit.
	if !relayInfo.IsAccountWallet && relayInfo.TokenId > 0 {
		enrolled, err := model.ReviewTokenQuotaTx(model.DB, relayInfo.TokenId)
		if err != nil {
			return nil, types.NewError(err, types.ErrorCodeQueryDataError, types.ErrOptionWithSkipRetry())
		}
		if enrolled {
			charge := &model.ReviewSharedCharge{
				SourceRequest: relayInfo.RequestId, UserID: relayInfo.UserId, TokenID: relayInfo.TokenId,
				TokenUnlimited: relayInfo.TokenUnlimited, TeamID: relayInfo.TokenTeamId, HeldQuota: preConsumedQuota,
			}
			if err := model.BeginReviewSharedCharge(charge); err != nil {
				switch {
				case errors.Is(err, model.ErrSharedWalletLimit):
					return nil, types.NewErrorWithStatusCode(err, types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry())
				case errors.Is(err, model.ErrSharedTokenLimit):
					return nil, types.NewErrorWithStatusCode(err, types.ErrorCodePreConsumeTokenQuotaFailed, http.StatusForbidden, types.ErrOptionWithSkipRetry())
				default:
					return nil, types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
				}
			}
			session.sharedCharge = charge
			session.preConsumedQuota, session.tokenConsumed = preConsumedQuota, preConsumedQuota
			session.syncRelayInfo()
			return session, nil
		}
	}
	if apiErr := session.preConsume(c, preConsumedQuota); apiErr != nil {
		return nil, apiErr
	}
	return session, nil
}

// InsertSharedBillingTask transfers ownership of ordinary asynchronous
// billing to the task only when publication and final settlement both commit.
func InsertSharedBillingTask(ctx context.Context, info *relaycommon.RelayInfo, task *model.Task, omit ...string) error {
	session, ok := info.Billing.(*BillingSession)
	if !ok || session.sharedCharge == nil {
		return task.InsertWithContext(ctx, omit...)
	}
	session.mu.Lock()
	defer session.mu.Unlock()
	if session.refunded || session.settled || session.sharedCharge.FinalAction != "" {
		return errors.New("shared task billing decision already made")
	}
	if err := session.sharedCharge.PublishTask(ctx, task, omit...); err != nil {
		// The upstream already returned a result. A failed publish or lost
		// acknowledgement is not proof that a refund is due.
		session.sharedHold = true
		common.SysError("shared task publication needs inspection: " + session.sharedCharge.ChargeID)
		return err
	}
	session.sharedCharge.FinalAction, session.sharedCharge.FinalQuota = "settle", task.Quota
	session.fundingSettled, session.tokenSettled, session.settled = true, true, true
	return nil
}
