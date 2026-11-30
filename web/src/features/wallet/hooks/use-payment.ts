/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import i18next from 'i18next'
import { useState, useCallback, useRef } from 'react'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'
import {
  createServerError,
  getServerErrorMessage,
} from '@/lib/server-error-message'

import {
  calculateAmount,
  calculateDirectAmount,
  calculateStripeAmount,
  calculateWaffoAmount,
  calculateWaffoPancakeAmount,
  quoteDirectPaymentInCents,
  requestPayment,
  requestDirectPayment,
  requestStripePayment,
  isApiSuccess,
} from '../api'
import {
  isStripePayment,
  isDirectPayment,
  isWaffoPayment,
  isWaffoPancakePayment,
  submitPaymentForm,
} from '../lib'
import type {
  AmountRequest,
  AmountResponse,
  DirectPaymentCheckout,
  DirectPaymentQuote,
} from '../types'

// ============================================================================
// Payment Hook
// ============================================================================

type AmountCalculator = (request: AmountRequest) => Promise<AmountResponse>

export interface PaymentAmountCalculators {
  regular: AmountCalculator
  stripe: AmountCalculator
  waffo: AmountCalculator
  waffoPancake: AmountCalculator
}

const defaultPaymentAmountCalculators: PaymentAmountCalculators = {
  regular: calculateAmount,
  stripe: calculateStripeAmount,
  waffo: calculateWaffoAmount,
  waffoPancake: calculateWaffoPancakeAmount,
}

export async function requestPaymentAmount(
  topupAmount: number,
  paymentType: string,
  calculators: PaymentAmountCalculators = defaultPaymentAmountCalculators
): Promise<number> {
  let calculator = calculators.regular
  if (isStripePayment(paymentType)) {
    calculator = calculators.stripe
  } else if (isWaffoPayment(paymentType)) {
    calculator = calculators.waffo
  } else if (isWaffoPancakePayment(paymentType)) {
    calculator = calculators.waffoPancake
  }

  const direct = isDirectPayment(paymentType)
  const response = direct
    ? await calculateDirectAmount({
        amount: topupAmount,
        payment_method: paymentType,
      })
    : await calculator({ amount: topupAmount })
  if (!isApiSuccess(response)) {
    if (direct) {
      const message =
        response.message === 'error' ? response.data : response.message
      throw createServerError({ ...response, message })
    }
    return 0
  }

  const amount = Number(response.data)
  return Number.isFinite(amount) && amount > 0 ? amount : 0
}

export function usePayment() {
  const [amount, setAmount] = useState<number>(0)
  const [quoteError, setQuoteError] = useState('')
  const [calculating, setCalculating] = useState(false)
  const latestQuote = useRef(0)
  const [processing, setProcessing] = useState(false)
  const [directCheckout, setDirectCheckout] =
    useState<DirectPaymentCheckout | null>(null)
  const clearQuote = useCallback(() => {
    ++latestQuote.current
    setAmount(0)
    setQuoteError('')
    setCalculating(false)
  }, [])

  // Calculate payment amount
  const calculatePaymentAmount = useCallback(
    async (topupAmount: number, paymentType: string) => {
      const quote = ++latestQuote.current
      setQuoteError('')
      setCalculating(true)
      try {
        const calculatedAmount = await requestPaymentAmount(
          topupAmount,
          paymentType
        )
        if (quote !== latestQuote.current) return 0
        if (calculatedAmount <= 0 && isDirectPayment(paymentType)) {
          setQuoteError(i18next.t('Payment request failed'))
        }
        setAmount(calculatedAmount)
        return calculatedAmount
      } catch (error) {
        if (quote === latestQuote.current) {
          setAmount(0)
          if (isDirectPayment(paymentType)) {
            setQuoteError(
              getServerErrorMessage(error, i18next.t('Payment request failed'))
            )
          }
        }
        return 0
      } finally {
        if (quote === latestQuote.current) setCalculating(false)
      }
    },
    []
  )

  const calculateDirectPaymentQuote = useCallback(
    async (
      cents: number,
      paymentType: string
    ): Promise<DirectPaymentQuote | null> => {
      const quote = ++latestQuote.current
      setQuoteError('')
      setCalculating(true)
      try {
        const response = await quoteDirectPaymentInCents({
          amount_cents: cents,
          payment_method: paymentType,
        })
        if (quote !== latestQuote.current) return null
        const data = response.data
        if (!isApiSuccess(response)) {
          const message = typeof data === 'string' ? data : response.message
          throw createServerError({ ...response, message })
        }
        if (
          !data ||
          typeof data !== 'object' ||
          data.amount_cents !== cents ||
          !Number.isSafeInteger(data.credit_quota) ||
          data.credit_quota < 0
        ) {
          throw new Error(i18next.t('Payment request failed'))
        }
        return data
      } catch (error) {
        if (quote === latestQuote.current) {
          setQuoteError(
            getServerErrorMessage(error, i18next.t('Payment request failed'))
          )
        }
        return null
      } finally {
        if (quote === latestQuote.current) setCalculating(false)
      }
    },
    []
  )

  // Process payment
  const processPayment = useCallback(
    async (topupAmount: number, paymentType: string, cents?: number) => {
      try {
        setProcessing(true)

        const isStripe = isStripePayment(paymentType)
        const amount = Math.floor(topupAmount)
        if (isDirectPayment(paymentType)) {
          const response = await requestDirectPayment({
            ...(cents === undefined ? { amount } : { amount_cents: cents }),
            payment_method: paymentType,
          })
          if (!isApiSuccess(response) || !response.data?.trade_no) {
            handleServerError(response, i18next.t('Payment request failed'))
            return false
          }
          setDirectCheckout(response.data)
          return true
        }

        const response = isStripe
          ? await requestStripePayment({
              amount,
              payment_method: 'stripe',
            })
          : await requestPayment({
              amount,
              payment_method: paymentType,
            })

        if (!isApiSuccess(response)) {
          handleServerError(response, i18next.t('Payment request failed'))
          return false
        }

        // Handle Stripe payment
        if (isStripe && response.data?.pay_link) {
          window.open(response.data.pay_link as string, '_blank')
          toast.success(i18next.t('Redirecting to payment page...'))
          return true
        }

        // Handle non-Stripe payment
        if (!isStripe && response.data) {
          const url = (response as unknown as { url?: string }).url
          if (url) {
            submitPaymentForm(url, response.data)
            toast.success(i18next.t('Redirecting to payment page...'))
            return true
          }
        }

        return false
      } catch (error) {
        handleServerError(error, i18next.t('Payment request failed'))
        return false
      } finally {
        setProcessing(false)
      }
    },
    []
  )

  return {
    amount,
    quoteError,
    calculating,
    processing,
    calculatePaymentAmount,
    calculateDirectPaymentQuote,
    clearQuote,
    processPayment,
    directCheckout,
    setDirectCheckout,
    setAmount,
  }
}
