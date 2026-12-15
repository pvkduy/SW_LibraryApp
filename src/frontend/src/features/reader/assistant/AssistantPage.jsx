import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CHAT_MAX_MESSAGE_CHARS,
  CHAT_MAX_TITLE_CHARS,
  DEFAULT_SETTINGS,
  resolveBookCardAction,
  validateChatTitle,
} from '@shelfhelp/shared'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { useCart } from '../catalog/useCart'
import { BackArrowIcon, CartIcon, HeartIcon, ShelfBookLogo, SparklesIcon } from '../catalog/CatalogIcons'
import { BookCoverImage } from '../components/BookCoverImage'
import historyIcon from '../../../components/icons/history.png'
import './assistant.css'

function formatResetTime(isoString) {
  if (!isoString) return 'shortly'
  try {
    return new Date(isoString).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: DEFAULT_SETTINGS.timezone,
    })
  } catch {
    return 'shortly'
  }
}

function normalizeRateQuota(raw) {
  if (!raw || typeof raw !== 'object') return null
  const hourLimit = Number(raw.hour_limit ?? DEFAULT_SETTINGS.chat.rate_per_hour)
  const dayLimit = Number(raw.day_limit ?? DEFAULT_SETTINGS.chat.rate_per_day)
  const hourUsed = Number(raw.hour_used ?? 0)
  const dayUsed = Number(raw.day_used ?? 0)
  const resetAt = raw.reset_at || null

  let resetAtMs = null
  if (resetAt) {
    const parsedReset = Date.parse(resetAt)
    if (Number.isFinite(parsedReset)) {
      const parsedServerNow = raw.server_now ? Date.parse(raw.server_now) : NaN
      resetAtMs = Number.isFinite(parsedServerNow)
        ? Date.now() + Math.max(0, parsedReset - parsedServerNow)
        : parsedReset
    }
  }

  return {
    hour_used: hourUsed,
    hour_limit: hourLimit,
    day_used: dayUsed,
    day_limit: dayLimit,
    reset_at: resetAt,
    resetAtMs,
  }
}

function isRateQuotaExhausted(quota, nowMs = Date.now()) {
  if (!quota) return false
  const hourExhausted = quota.hour_used >= quota.hour_limit
  const dayExhausted = quota.day_used >= quota.day_limit
  if (!hourExhausted && !dayExhausted) return false
  if (quota.resetAtMs != null && nowMs >= quota.resetAtMs) return false
  return true
}

function buildRateLimitNotice(quota) {
  if (!isRateQuotaExhausted(quota)) return null
  const hourUsed = quota?.hour_used ?? DEFAULT_SETTINGS.chat.rate_per_hour
  const hourLimit = quota?.hour_limit ?? DEFAULT_SETTINGS.chat.rate_per_hour
  const dayUsed = quota?.day_used ?? DEFAULT_SETTINGS.chat.rate_per_day
  const dayLimit = quota?.day_limit ?? DEFAULT_SETTINGS.chat.rate_per_day
  const formattedReset = quota?.reset_at ? formatResetTime(quota.reset_at) : null
  const resetLabel = formattedReset && formattedReset !== 'shortly' ? formattedReset : null
  const isHourLimit = hourUsed >= hourLimit || dayUsed < dayLimit

  return {
    title: isHourLimit
      ? `Hourly message limit reached (${hourUsed}/${hourLimit})`
      : `Daily message limit reached (${dayUsed}/${dayLimit})`,
    body: resetLabel
      ? `To ensure fair access for all students, please wait until ${resetLabel} before sending your next inquiry.`
      : 'To ensure fair access for all students, please wait until your quota resets before sending your next inquiry.',
    resetLabel,
  }
}

function RecommendationCarousel({ count, children }) {
  const trackRef = useRef(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const clampedIndex = Math.min(activeIndex, Math.max(0, count - 1))

  const scrollToIndex = (index) => {
    const track = trackRef.current
    if (!track) return
    const bounded = Math.max(0, Math.min(index, count - 1))
    const card = track.children[bounded]
    if (!card) return
    track.scrollTo({
      left: card.offsetLeft - track.offsetLeft,
      behavior: 'smooth',
    })
    setActiveIndex(bounded)
  }

  const handleScroll = () => {
    const track = trackRef.current
    if (!track || track.children.length === 0) return
    const scrollLeft = track.scrollLeft
    let nearest = 0
    let bestDist = Infinity
    for (let i = 0; i < track.children.length; i += 1) {
      const dist = Math.abs(track.children[i].offsetLeft - track.offsetLeft - scrollLeft)
      if (dist < bestDist) {
        bestDist = dist
        nearest = i
      }
    }
    setActiveIndex(nearest)
  }

  return (
    <div className="sh-ai-carousel">
      {count > 1 && (
        <div className="sh-ai-carousel-bar">
          <span className="sh-ai-carousel-counter">
            Book {clampedIndex + 1} of {count}
          </span>
          <div className="sh-ai-carousel-controls">
            <button
              type="button"
              className="sh-ai-carousel-nav-btn"
              aria-label="Previous recommendation"
              disabled={clampedIndex <= 0}
              onClick={() => scrollToIndex(clampedIndex - 1)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <button
              type="button"
              className="sh-ai-carousel-nav-btn"
              aria-label="Next recommendation"
              disabled={clampedIndex >= count - 1}
              onClick={() => scrollToIndex(clampedIndex + 1)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>
        </div>
      )}

      <div
        ref={trackRef}
        className={`sh-ai-cards ${count === 1 ? 'single' : ''}`}
        onScroll={handleScroll}
      >
        {children}
      </div>

      {count > 1 && (
        <div className="sh-ai-carousel-dots" role="tablist" aria-label="Recommended books">
          {Array.from({ length: count }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={idx === clampedIndex}
              aria-label={`Show recommendation ${idx + 1}`}
              className={`sh-ai-carousel-dot ${idx === clampedIndex ? 'active' : ''}`}
              onClick={() => scrollToIndex(idx)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Progressively reveals freshly arrived assistant text at a natural reading pace,
 * capped under ~900ms so responses feel alive without ever dragging.
 */
function StreamingText({ text, active, onDone }) {
  const fullText = String(text || '')
  const [visibleLen, setVisibleLen] = useState(() => (active ? 0 : fullText.length))
  const doneRef = useRef(false)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    if (!active) {
      setVisibleLen(fullText.length)
      return undefined
    }
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    if (reduced || fullText.length <= 2) {
      setVisibleLen(fullText.length)
      if (!doneRef.current) {
        doneRef.current = true
        onDoneRef.current?.()
      }
      return undefined
    }

    doneRef.current = false
    const tokens = fullText.match(/\S+\s*/g) || [fullText]
    const totalMs = Math.min(880, Math.max(280, tokens.length * 22))
    let rafId = 0
    const start = performance.now()

    const step = (now) => {
      const progress = Math.min(1, (now - start) / totalMs)
      // Gentle ease-out so the tail settles softly
      const eased = 1 - (1 - progress) * (1 - progress)
      const count = Math.max(1, Math.round(eased * tokens.length))
      let len = 0
      for (let i = 0; i < count; i++) len += tokens[i].length
      setVisibleLen(len)

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step)
      } else if (!doneRef.current) {
        doneRef.current = true
        onDoneRef.current?.()
      }
    }

    rafId = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(rafId)
  }, [active, fullText])

  const shown = active ? fullText.slice(0, visibleLen) : fullText
  const stillStreaming = active && visibleLen < fullText.length

  return (
    <p className="sh-ai-assistant-text">
      {shown}
      {stillStreaming && <span className="sh-ai-stream-cursor" aria-hidden="true" />}
    </p>
  )
}

export function AssistantPage({
  user,
  profile,
  initialChatId = null,
  onActiveChatChange,
  initialPrompt = '',
  onConsumeInitialPrompt,
  onBack,
  onOpenBook,
  onOpenCart,
  onSuggestBook,
}) {
  const {
    cartItems,
    cartCount,
    wishlistIds,
    activeLoanBookIds,
    addToCart,
    toggleWishlist,
  } = useCart()

  const uid = user?.id ?? null
  const isRestricted = profile?.status === 'restricted'
  const hasDebtHold = (profile?.debt_outstanding || 0) > 0

  const chatsCacheKey = uid ? `reader:assistantChats:${uid}` : ''
  const cachedChats = getCachedView(chatsCacheKey)
  const [chats, setChats] = useState(() => cachedChats || [])
  const [activeChatId, setActiveChatIdState] = useState(initialChatId)
  const setActiveChatId = useCallback(
    (id) => {
      setActiveChatIdState(id)
      onActiveChatChange?.(id)
    },
    [onActiveChatChange],
  )
  const [messages, setMessages] = useState([])
  const [booksById, setBooksById] = useState({})
  const [loadingChats, setLoadingChats] = useState(() => cachedChats === undefined)
  const [loadingMessages, setLoadingMessages] = useState(false)

  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [streamingMsgId, setStreamingMsgId] = useState(null)
  const [rateQuota, setRateQuota] = useState(null)
  const [generalError, setGeneralError] = useState(null)
  const [actionToast, setActionToast] = useState(null)
  const [toastLeaving, setToastLeaving] = useState(false)
  const [busyBookId, setBusyBookId] = useState(null)
  const [poppingWishlistId, setPoppingWishlistId] = useState(null)
  const heartTimerRef = useRef(null)

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [openMenuChatId, setOpenMenuChatId] = useState(null)
  const [renamingChatId, setRenamingChatId] = useState(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameError, setRenameError] = useState(null)

  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const loadedInitialChatRef = useRef(false)

  const cartBookIdSet = useMemo(() => new Set(cartItems.map((c) => c.book_id)), [cartItems])
  const wishlistIdSet = useMemo(() => new Set(wishlistIds), [wishlistIds])
  const activeLoanIdSet = useMemo(() => new Set(activeLoanBookIds), [activeLoanBookIds])

  const charCount = input.length
  const isOverLimit = charCount > CHAT_MAX_MESSAGE_CHARS
  const rateLimitNotice = buildRateLimitNotice(rateQuota)
  const isQuotaReached = Boolean(rateLimitNotice)
  const canSend = !sending && !isQuotaReached && input.trim().length > 0 && !isOverLimit

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setInput(initialPrompt.trim().slice(0, CHAT_MAX_MESSAGE_CHARS))
      onConsumeInitialPrompt?.()
      inputRef.current?.focus()
    }
  }, [initialPrompt, onConsumeInitialPrompt])

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [messages, sending, streamingMsgId, scrollToBottom])

  useEffect(() => {
    if (!actionToast) {
      setToastLeaving(false)
      return
    }
    setToastLeaving(false)
    const fadeTimer = window.setTimeout(() => {
      setToastLeaving(true)
    }, 3600)
    const clearTimer = window.setTimeout(() => {
      setActionToast(null)
      setToastLeaving(false)
    }, 3900)
    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(clearTimer)
    }
  }, [actionToast])

  const hydrateBooksByIds = useCallback(async (ids) => {
    const unique = [...new Set((ids || []).filter(Boolean))]
    if (unique.length === 0) return

    const { data } = await supabase
      .from('books')
      .select(
        'id, title, authors, category, field, language, collection, shelf_location, cover_path, total_copies, available_copies, rating_avg, rating_count, status',
      )
      .in('id', unique)

    if (Array.isArray(data) && data.length > 0) {
      setBooksById((prev) => {
        const next = { ...prev }
        for (const b of data) next[b.id] = b
        return next
      })
    }
  }, [])

  const loadChats = useCallback(async () => {
    if (!uid) return
    if (getCachedView(chatsCacheKey) === undefined) setLoadingChats(true)
    const { data, error } = await supabase
      .from('chats')
      .select('id, title, created_at, updated_at, expires_at')
      .eq('uid', uid)
      .order('updated_at', { ascending: false })

    if (!error && Array.isArray(data)) {
      setCachedView(chatsCacheKey, data)
      setChats(data)
    }
    setLoadingChats(false)
  }, [uid, chatsCacheKey])

  const loadRateQuota = useCallback(async () => {
    if (!uid) return
    try {
      const data = await api.invoke('chat-send', { check_only: true })
      if (data?.rate_limit) {
        setRateQuota(normalizeRateQuota(data.rate_limit))
      }
    } catch {
      // Non-fatal: server still enforces rate limits on send
    }
  }, [uid])

  useEffect(() => {
    loadChats()
    loadRateQuota()
  }, [loadChats, loadRateQuota])

  useEffect(() => {
    if (!rateQuota?.resetAtMs) return undefined
    const delay = Math.max(0, rateQuota.resetAtMs - Date.now())
    const timer = window.setTimeout(() => {
      loadRateQuota()
    }, delay + 500)
    return () => window.clearTimeout(timer)
  }, [rateQuota?.resetAtMs, loadRateQuota])

  const loadMessagesForChat = useCallback(
    async (chatId) => {
      if (!uid || !chatId) {
        setMessages([])
        return
      }
      setLoadingMessages(true)
      setGeneralError(null)
      const { data, error } = await supabase
        .from('chat_messages')
        .select('id, chat_id, role, text, book_ids, metadata, created_at')
        .eq('chat_id', chatId)
        .eq('uid', uid)
        .order('created_at', { ascending: true })

      if (!error && Array.isArray(data)) {
        setMessages(data)
        const allBookIds = data.flatMap((m) => (Array.isArray(m.book_ids) ? m.book_ids : []))
        await hydrateBooksByIds(allBookIds)
      } else if (error) {
        setGeneralError('Could not load conversation messages.')
      }
      setLoadingMessages(false)
    },
    [uid, hydrateBooksByIds],
  )

  useEffect(() => {
    if (loadedInitialChatRef.current) return
    loadedInitialChatRef.current = true
    if (initialChatId) {
      loadMessagesForChat(initialChatId)
    }
  }, [initialChatId, loadMessagesForChat])

  const handleSelectChat = async (chatId) => {
    setActiveChatId(chatId)
    setOpenMenuChatId(null)
    setSidebarOpen(false)
    setGeneralError(null)
    await loadMessagesForChat(chatId)
  }

  const handleNewChat = () => {
    setActiveChatId(null)
    setOpenMenuChatId(null)
    setMessages([])
    setStreamingMsgId(null)
    setSidebarOpen(false)
    setGeneralError(null)
    inputRef.current?.focus()
  }

  const startRename = (chat) => {
    setOpenMenuChatId(null)
    setRenamingChatId(chat.id)
    setRenameDraft(chat.title)
    setRenameError(null)
  }

  const handleSaveRename = async (e, chatId) => {
    e.preventDefault()
    const check = validateChatTitle(renameDraft)
    if (!check.ok) {
      setRenameError(check.error)
      return
    }
    const { error } = await supabase
      .from('chats')
      .update({ title: check.value })
      .eq('id', chatId)
      .eq('uid', uid)

    if (error) {
      setRenameError('Could not rename conversation.')
      return
    }
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, title: check.value } : c)))
    setRenamingChatId(null)
    setRenameError(null)
  }

  const handleDeleteChat = async (chatId) => {
    setOpenMenuChatId(null)
    const { error } = await supabase
      .from('chats')
      .delete()
      .eq('id', chatId)
      .eq('uid', uid)

    if (error) {
      setGeneralError('Could not delete conversation.')
      return
    }
    setChats((prev) => prev.filter((c) => c.id !== chatId))
    if (activeChatId === chatId) {
      setActiveChatId(null)
      setMessages([])
    }
    if (renamingChatId === chatId) {
      setRenamingChatId(null)
    }
  }

  const handleSend = async (e) => {
    e?.preventDefault()
    if (!canSend || isRateQuotaExhausted(rateQuota)) return

    const draft = input.trim()
    const tempUserId = `temp-user-${Date.now()}`
    const optimisticUserMsg = {
      id: tempUserId,
      chat_id: activeChatId,
      role: 'user',
      text: draft,
      book_ids: [],
      metadata: {},
      created_at: new Date().toISOString(),
    }

    setSending(true)
    setGeneralError(null)
    setActionToast(null)
    setMessages((prev) => [...prev, optimisticUserMsg])
    setInput('')

    try {
      const data = await api.invoke('chat-send', {
        chat_id: activeChatId,
        message: draft,
      })

      if (Array.isArray(data.books) && data.books.length > 0) {
        setBooksById((prev) => {
          const next = { ...prev }
          for (const b of data.books) next[b.id] = b
          return next
        })
      }

      if (data.chat) {
        setActiveChatId(data.chat.id)
        setChats((prev) => {
          const filtered = prev.filter((c) => c.id !== data.chat.id)
          return [data.chat, ...filtered]
        })
      }

      if (data.rate_limit) {
        setRateQuota(normalizeRateQuota(data.rate_limit))
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUserId),
        { ...data.user_message, _renderKey: tempUserId },
        data.assistant_message,
      ])
      if (data.assistant_message?.id) {
        setStreamingMsgId(data.assistant_message.id)
      }
    } catch (err) {
      // Remove optimistic bubble and restore input text so student never loses their query (UC-17 §2.2.2 & §5.2)
      setMessages((prev) => prev.filter((m) => m.id !== tempUserId))
      setInput(draft)

      if (err.reason === 'RATE_LIMITED') {
        const nextQuota = normalizeRateQuota(
          err.details ?? {
            hour_used: DEFAULT_SETTINGS.chat.rate_per_hour,
            hour_limit: DEFAULT_SETTINGS.chat.rate_per_hour,
          },
        )
        setRateQuota(nextQuota)
      } else {
        setGeneralError(err.message || 'Unable to reach ShelfHelp AI right now. Please try again.')
      }
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleAddToCart = async (book) => {
    setBusyBookId(book.id)
    setActionToast(null)
    const res = await addToCart(book, null, 7)
    setBusyBookId(null)
    if (res.ok) {
      setActionToast({
        type: 'success',
        text: `Added "${book.title}" to your borrowing cart.`,
        showCartLink: true,
      })
    } else {
      setActionToast({ type: 'error', text: res.error || 'Could not add book to cart.' })
    }
  }

  const handleReserve = async (book) => {
    setBusyBookId(book.id)
    setActionToast(null)
    try {
      const data = await api.invoke('reserve-book', { book_id: book.id })
      if (!data?.success) throw new Error(data?.message || 'Could not reserve book.')
      setActionToast({ type: 'success', text: data.message })
    } catch (err) {
      setActionToast({ type: 'error', text: err.message || 'Reservation failed.' })
    } finally {
      setBusyBookId(null)
    }
  }

  useEffect(() => () => {
    if (heartTimerRef.current) window.clearTimeout(heartTimerRef.current)
  }, [])

  const handleToggleWishlist = async (book) => {
    setBusyBookId(book.id)
    const res = await toggleWishlist(book.id)
    setBusyBookId(null)
    if (res.ok) {
      if (res.wishlisted) {
        if (heartTimerRef.current) window.clearTimeout(heartTimerRef.current)
        setPoppingWishlistId(null)
        window.requestAnimationFrame(() => {
          setPoppingWishlistId(book.id)
          heartTimerRef.current = window.setTimeout(() => setPoppingWishlistId(null), 460)
        })
      }
      setActionToast({
        type: 'success',
        text: res.wishlisted ? `Saved "${book.title}" to your wishlist.` : `Removed "${book.title}" from your wishlist.`,
      })
    } else {
      setActionToast({ type: 'error', text: res.error || 'Could not update wishlist.' })
    }
  }

  return (
    <div className="sh-ai-page">
      <header className="sh-ai-header">
        <div className="sh-ai-header-inner">
          <div className="sh-ai-header-left">
            <button
              type="button"
              className="sh-ai-header-btn sh-ai-header-btn-icon"
              aria-label="Back to catalog"
              onClick={onBack}
            >
              <BackArrowIcon size={22} />
            </button>
          </div>

          <div className="sh-ai-brand">
            <ShelfBookLogo size={24} />
            <span>ShelfHelpAI</span>
          </div>

          <div className="sh-ai-header-right">
            {onOpenCart && (
              <button
                type="button"
                className="sh-ai-header-btn sh-ai-header-btn-icon sh-ai-cart-btn"
                aria-label="Open borrowing cart"
                title="Borrowing Cart"
                onClick={onOpenCart}
              >
                <CartIcon size={20} />
                {cartCount > 0 && <span className="sh-ai-cart-badge">{cartCount}</span>}
              </button>
            )}
            <button
              type="button"
              className="sh-ai-header-btn sh-ai-header-btn-icon sh-ai-mobile-only"
              aria-label="Toggle chat history"
              title="Chat History"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <img src={historyIcon} alt="" width={20} height={20} style={{ display: 'block' }} />
            </button>
          </div>
        </div>
      </header>

      <div className="sh-ai-body">
        <div
          className={`sh-ai-sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />

        <aside className={`sh-ai-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Chat history">
          <div className="sh-ai-sidebar-top">
            <h2 className="sh-ai-sidebar-title">Conversations</h2>
            <button
              type="button"
              className="sh-ai-sidebar-close-btn sh-ai-mobile-only"
              aria-label="Close chat history"
              title="Close"
              onClick={() => setSidebarOpen(false)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M19,2H5C2.243,2,0,4.243,0,7v10c0,2.757,2.243,5,5,5h14c2.757,0,5-2.243,5-5V7c0-2.757-2.243-5-5-5ZM2,17V7c0-1.654,1.346-3,3-3h4V20H5c-1.654,0-3-1.346-3-3Zm20,0c0,1.654-1.346,3-3,3H11V4h8c1.654,0,3,1.346,3,3v10ZM7,11c0,.553-.447,1-1,1h-1c-.553,0-1-.447-1-1s.447-1,1-1h1c.553,0,1,.447,1,1Zm0,4c0,.553-.447,1-1,1h-1c-.553,0-1-.447-1-1s.447-1,1-1h1c.553,0,1,.447,1,1ZM4,7c0-.553,.447-1,1-1h1c.553,0,1,.447,1,1s-.447,1-1,1h-1c-.553,0-1-.447-1-1Z" />
              </svg>
            </button>
          </div>

          <button type="button" className="sh-ai-new-chat-btn" onClick={handleNewChat}>
            + New Chat
          </button>

          <div className="sh-ai-history-list">
            {loadingChats ? (
              <div className="sh-ai-history-skeletons" aria-busy="true" aria-label="Loading chats">
                <span className="sh-skeleton" style={{ height: '36px', borderRadius: '10px' }} />
                <span className="sh-skeleton" style={{ height: '36px', borderRadius: '10px', width: '88%' }} />
                <span className="sh-skeleton" style={{ height: '36px', borderRadius: '10px', width: '94%' }} />
              </div>
            ) : chats.length === 0 ? (
              <div className="sh-ai-history-empty">No saved conversations yet.</div>
            ) : (
              chats.map((chat) => {
                const isRenaming = renamingChatId === chat.id
                return (
                  <div
                    key={chat.id}
                    className={`sh-ai-history-item ${activeChatId === chat.id ? 'active' : ''}`}
                  >
                    {isRenaming ? (
                      <form className="sh-ai-rename-form" onSubmit={(e) => handleSaveRename(e, chat.id)}>
                        <input
                          type="text"
                          className="sh-ai-rename-input"
                          value={renameDraft}
                          maxLength={CHAT_MAX_TITLE_CHARS}
                          onChange={(e) => {
                            setRenameDraft(e.target.value)
                            setRenameError(null)
                          }}
                          aria-label="Conversation title"
                          autoFocus
                        />
                        <div className="sh-ai-rename-meta">
                          <span>
                            {renameDraft.trim().length}/{CHAT_MAX_TITLE_CHARS}
                          </span>
                          <div className="sh-ai-history-actions">
                            <button type="submit" className="sh-ai-mini-btn">
                              Save
                            </button>
                            <button
                              type="button"
                              className="sh-ai-mini-btn"
                              onClick={() => {
                                setRenamingChatId(null)
                                setRenameError(null)
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                        {renameError && (
                          <span style={{ color: 'var(--error-red)', fontSize: '11px' }}>{renameError}</span>
                        )}
                      </form>
                    ) : (
                      <div className="sh-ai-history-row">
                        <button
                          type="button"
                          className="sh-ai-history-select"
                          title={chat.title}
                          onClick={() => handleSelectChat(chat.id)}
                        >
                          {chat.title}
                        </button>
                        <div className="sh-ai-menu-wrap">
                          <button
                            type="button"
                            className="sh-ai-menu-trigger"
                            aria-label={`Options for ${chat.title}`}
                            aria-haspopup="menu"
                            aria-expanded={openMenuChatId === chat.id}
                            onClick={(ev) => {
                              ev.stopPropagation()
                              setOpenMenuChatId((prev) => (prev === chat.id ? null : chat.id))
                            }}
                          >
                            ⋯
                          </button>
                          {openMenuChatId === chat.id && (
                            <div className="sh-ai-menu-dropdown" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="sh-ai-menu-item"
                                onClick={() => startRename(chat)}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sh-ai-menu-item danger"
                                onClick={() => handleDeleteChat(chat.id)}
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </aside>

        <main className="sh-ai-main">
          {isRestricted && (
            <div className="sh-ai-notice-banner info" role="status">
              Your account is restricted. You can still ask ShelfHelp AI for book recommendations in read-only mode, but borrowing and reserving are disabled.
            </div>
          )}

          <section
            className="sh-ai-messages"
            role="log"
            aria-live="polite"
            aria-label="ShelfHelp AI conversation"
          >
            {loadingMessages ? (
              <div className="sh-ai-chat-skeletons" aria-busy="true" aria-label="Loading conversation">
                <div className="sh-ai-turn user">
                  <span className="sh-skeleton" style={{ width: '58%', height: '46px', borderRadius: '18px 18px 4px 18px' }} />
                </div>
                <div className="sh-ai-turn assistant">
                  <div className="sh-ai-bubble-assistant" style={{ display: 'grid', gap: '9px' }}>
                    <span className="sh-skeleton" style={{ width: '96px', height: '14px' }} />
                    <span className="sh-skeleton" style={{ width: '96%', height: '13px' }} />
                    <span className="sh-skeleton" style={{ width: '88%', height: '13px' }} />
                    <span className="sh-skeleton" style={{ width: '64%', height: '13px' }} />
                  </div>
                </div>
              </div>
            ) : messages.length === 0 && !sending ? (
              <div className="sh-ai-welcome">
                <div className="sh-ai-welcome-badge">
                  <SparklesIcon size={40} color="#6e472a" />
                </div>
                <h2>Ask ShelfHelp AI</h2>
                <p>
                  Describe your coursework, research topic and I&apos;ll recommend matching books from our library catalog with live availability status.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg._renderKey || msg.id} className="sh-ai-turn user">
                      <div className="sh-ai-bubble-user">{msg.text}</div>
                    </div>
                  )
                }

                const isStreaming = streamingMsgId === msg.id
                const meta = msg.metadata || {}
                const recs = Array.isArray(meta.recommendations) ? meta.recommendations : []
                const fallbackIds = Array.isArray(msg.book_ids) ? msg.book_ids : []
                const displayRecs =
                  recs.length > 0
                    ? recs
                    : fallbackIds.map((id) => ({ book_id: id, reason: '', similarity: null }))

                return (
                  <div key={msg.id} className="sh-ai-turn assistant">
                    <div className="sh-ai-bubble-assistant">
                      <div className="sh-ai-assistant-label">ShelfHelpAI</div>
                      <StreamingText
                        text={msg.text}
                        active={isStreaming}
                        onDone={() => setStreamingMsgId((cur) => (cur === msg.id ? null : cur))}
                      />

                      {!isStreaming && meta.loan_awareness_note && (
                        <p className="sh-ai-assistant-text sh-ai-assistant-para sh-ai-extras-in">
                          {meta.loan_awareness_note}
                        </p>
                      )}

                      {!isStreaming && meta.reading_order && displayRecs.length >= 2 && (
                        <p className="sh-ai-assistant-text sh-ai-assistant-para sh-ai-extras-in">
                          {meta.reading_order}
                        </p>
                      )}

                      {!isStreaming && meta.degraded_mode && (
                        <div className="sh-ai-degraded-note sh-ai-extras-in" role="status">
                          {meta.degraded_mode === 'keyword_fallback'
                            ? 'AI semantic search is temporarily unavailable — showing keyword matches from the catalog.'
                            : 'AI explanations are unavailable — showing top retrieved catalog titles.'}
                        </div>
                      )}

                      {!isStreaming && (meta.no_match || meta.suggest_acquisition) && (
                        <div className="sh-ai-suggest-box sh-ai-extras-in">
                          <span style={{ fontSize: '12.5px', color: '#5b5046' }}>
                            {meta.no_match
                              ? 'Want the library to acquire books on this topic?'
                              : 'These are the closest matches in our catalog — didn’t find the exact book you need?'}
                          </span>
                          <button
                            type="button"
                            className="sh-ai-btn-primary"
                            onClick={() =>
                              onSuggestBook?.(
                                meta.suggestion_prefill || {
                                  title: '',
                                  reason: msg.text,
                                },
                              )
                            }
                          >
                            Suggest a new book to the library
                          </button>
                        </div>
                      )}
                    </div>

                    {!isStreaming && displayRecs.some((rec) => Boolean(booksById[rec.book_id])) && (
                      <RecommendationCarousel
                        count={displayRecs.filter((rec) => Boolean(booksById[rec.book_id])).length}
                      >
                        {displayRecs.map((rec) => {
                          const book = booksById[rec.book_id]
                          if (!book) return null

                          const available = Number(book.available_copies || 0)
                          const total = Number(book.total_copies || 0)
                          const wishlisted = wishlistIdSet.has(book.id)
                          const actionType = resolveBookCardAction({
                            availableCopies: available,
                            isRestricted,
                            hasDebtHold,
                            inCart: cartBookIdSet.has(book.id),
                            hasActiveLoan: activeLoanIdSet.has(book.id),
                          })
                          const matchPct =
                            typeof rec.similarity === 'number' && Number.isFinite(rec.similarity)
                              ? Math.round(rec.similarity * 100)
                              : null
                          const pillParts = [
                            matchPct != null ? `${matchPct}% match` : null,
                            book.category || book.field || null,
                          ].filter(Boolean)

                          const isPremium = book.collection === 'premium'

                          return (
                            <article key={book.id} className="sh-ai-book-card">
                              {(pillParts.length > 0 || isPremium) && (
                                <div className="sh-ai-book-pill-row">
                                  {pillParts.length > 0 && (
                                    <div className={`sh-ai-book-pill ${matchPct == null ? 'neutral' : ''}`}>
                                      {pillParts.join(' • ')}
                                    </div>
                                  )}
                                  {isPremium && (
                                    <span className="sh-ai-badge-premium">Premium</span>
                                  )}
                                </div>
                              )}

                              <div className="sh-ai-book-body">
                                <BookCoverImage
                                  coverPath={book.cover_path}
                                  alt={book.title}
                                  className="sh-ai-book-cover"
                                  onClick={() => onOpenBook?.(book.id)}
                                  fallback={
                                    <div
                                      className="sh-ai-book-cover-fallback"
                                      onClick={() => onOpenBook?.(book.id)}
                                      role="button"
                                      tabIndex={0}
                                      onKeyDown={(ev) => {
                                        if (ev.key === 'Enter') onOpenBook?.(book.id)
                                      }}
                                    >
                                      {(book.title || 'B').charAt(0).toUpperCase()}
                                    </div>
                                  }
                                />

                                <div className="sh-ai-book-info">
                                  <button
                                    type="button"
                                    className="sh-ai-book-title"
                                    onClick={() => onOpenBook?.(book.id)}
                                  >
                                    {book.title}
                                  </button>
                                  <div className="sh-ai-book-authors">
                                    {(book.authors || []).join(', ') || 'Unknown Author'}
                                  </div>

                                  {rec.reason && !meta.degraded_mode && (
                                    <p className="sh-ai-book-reason">{rec.reason}</p>
                                  )}

                                  <div className="sh-ai-book-status-row">
                                    <span
                                      className={`sh-ai-avail ${available > 0 ? 'available' : 'unavailable'}`}
                                    >
                                      <span className="sh-ai-avail-dot" />
                                      {available > 0
                                        ? `Available (${available} of ${total} ${total === 1 ? 'copy' : 'copies'})`
                                        : 'Not available at the moment'}
                                    </span>
                                    {book.shelf_location && (
                                      <span className="sh-ai-shelf">Shelf: {book.shelf_location}</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="sh-ai-book-actions">
                                <div className="sh-ai-book-actions-left">
                                  <button
                                    type="button"
                                    className={`sh-ai-wishlist-btn ${wishlisted ? 'active' : ''}`}
                                    aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                                    title={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                                    disabled={isRestricted || busyBookId === book.id}
                                    onClick={() => handleToggleWishlist(book)}
                                  >
                                    <span className={`sh-heart-wrap ${poppingWishlistId === book.id ? 'is-popping' : ''}`}>
                                      <HeartIcon size={17} filled={wishlisted} />
                                    </span>
                                  </button>

                                  {actionType === 'add_to_cart' && (
                                    <button
                                      type="button"
                                      className="sh-ai-btn-outline"
                                      disabled={busyBookId === book.id}
                                      onClick={() => handleAddToCart(book)}
                                    >
                                      Add to Cart
                                    </button>
                                  )}
                                  {actionType === 'in_cart' && (
                                    <button
                                      type="button"
                                      className="sh-ai-btn-outline"
                                      onClick={onOpenCart}
                                    >
                                      In Cart
                                    </button>
                                  )}
                                  {actionType === 'already_borrowed' && (
                                    <button type="button" className="sh-ai-btn-outline" disabled>
                                      Active Loan
                                    </button>
                                  )}
                                  {actionType === 'reserve' && (
                                    <button
                                      type="button"
                                      className="sh-ai-btn-outline"
                                      disabled={busyBookId === book.id}
                                      onClick={() => handleReserve(book)}
                                    >
                                      Reserve
                                    </button>
                                  )}
                                  {actionType === 'blocked_restricted' && (
                                    <button type="button" className="sh-ai-btn-outline" disabled title="Account restricted">
                                      Read-Only
                                    </button>
                                  )}
                                  {actionType === 'blocked_debt' && (
                                    <button type="button" className="sh-ai-btn-outline" disabled title="Settle outstanding fees first">
                                      Debt Hold
                                    </button>
                                  )}
                                </div>

                                <div className="sh-ai-book-actions-right">
                                  <button
                                    type="button"
                                    className="sh-ai-btn-primary"
                                    onClick={() => onOpenBook?.(book.id)}
                                  >
                                    View Book Details
                                  </button>
                                </div>
                              </div>
                            </article>
                          )
                        })}
                      </RecommendationCarousel>
                    )}
                  </div>
                )
              })
            )}

            {sending && (
              <div className="sh-ai-turn assistant">
                <div className="sh-ai-typing" role="status" aria-label="ShelfHelp AI is thinking">
                  <span>ShelfHelpAI is searching the catalog</span>
                  <span className="sh-ai-typing-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </section>

          <div className="sh-ai-composer-wrap">
            {actionToast && (
              <div
                className={`sh-ai-notice-banner sh-ai-toast ${actionToast.type}${toastLeaving ? ' leaving' : ''}`}
                role="status"
              >
                <span>
                  {actionToast.text}{' '}
                  {actionToast.showCartLink && onOpenCart && (
                    <button
                      type="button"
                      onClick={onOpenCart}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'inherit',
                        fontWeight: 700,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                      }}
                    >
                      Open Cart
                    </button>
                  )}
                </span>
              </div>
            )}
            {rateLimitNotice && (
              <section className="sh-ai-limit-alert" role="alert">
                <span className="sh-ai-limit-alert-icon" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v6l4 2" />
                  </svg>
                </span>
                <div className="sh-ai-limit-alert-copy">
                  <strong>{rateLimitNotice.title}</strong>
                  <p>{rateLimitNotice.body}</p>
                </div>
                {rateLimitNotice.resetLabel && (
                  <div className="sh-ai-limit-alert-aside">
                    <span>Resets at</span>
                    <strong>{rateLimitNotice.resetLabel}</strong>
                  </div>
                )}
              </section>
            )}
            {generalError && (
              <div className="sh-ai-notice-banner error" role="alert" style={{ margin: '0 0 10px' }}>
                {generalError}
              </div>
            )}

            <form
              className={`sh-ai-composer-shell ${isOverLimit ? 'over-limit' : ''}`}
              onSubmit={handleSend}
            >
              <textarea
                ref={inputRef}
                className="sh-ai-textarea"
                rows={1}
                value={input}
                disabled={sending}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about books, topics, or coursework…"
                aria-label="Message ShelfHelp AI"
              />
              <button
                type="submit"
                className="sh-ai-send-btn"
                disabled={!canSend}
                aria-label="Send message"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19V5" />
                  <path d="M5 12l7-7 7 7" />
                </svg>
              </button>
            </form>

            <div className="sh-ai-composer-meta">
              <span className={`sh-ai-char-counter ${isOverLimit ? 'over' : ''}`}>
                {charCount.toLocaleString('en-US')} / {CHAT_MAX_MESSAGE_CHARS.toLocaleString('en-US')} characters
              </span>
              {rateQuota && (
                <span className={`sh-ai-quota-counter ${isQuotaReached ? 'over' : ''}`}>
                  {rateQuota.hour_used} / {rateQuota.hour_limit} messages this hour
                </span>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
