import { Suspense, lazy, useEffect, useState } from 'react'
import '../App.css'
import '../features/auth/auth.css'
import { ErrorBoundary } from '../components/ErrorBoundary.jsx'
import { OfflineBanner } from '../components/OfflineBanner.jsx'
import { supabase } from '../lib/supabase'
import { resolveReaderNotificationLink } from '../lib/notificationLinks'
import { useAuth } from '../features/auth/AuthContext.jsx'
import { LoginPage } from '../features/auth/LoginPage.jsx'
import { RegisterPage } from '../features/auth/RegisterPage.jsx'
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage.jsx'
import { VerifyOtpPage } from '../features/auth/VerifyOtpPage.jsx'
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage.jsx'
import { AuthSuccessModal, AuthErrorModal, AuthConfirmModal } from '../features/auth/components/AuthModals.jsx'
import { ReaderLayout } from '../features/reader/components/ReaderLayout.jsx'
import {
  BookDetailSkeleton,
  FinesSkeleton,
  LoansSkeleton,
  NotificationsSkeleton,
  ReceiptListSkeleton,
} from '../features/reader/components/ReaderSkeletons.jsx'
import { CartProvider } from '../features/reader/catalog/CartProvider.jsx'
import { useCart } from '../features/reader/catalog/useCart.js'
import { CataloguePage } from '../features/reader/catalog/CataloguePage.jsx'

// Route-level code-splitting: Admin bundles are never downloaded in Reader mode
const AdminLayout = lazy(() => import('../features/admin/components/AdminLayout.jsx').then((m) => ({ default: m.AdminLayout })))
const CirculationPage = lazy(() => import('../features/admin/circulation/CirculationPage.jsx').then((m) => ({ default: m.CirculationPage })))
const BooksPage = lazy(() => import('../features/admin/books/BooksPage.jsx').then((m) => ({ default: m.BooksPage })))
const QueuesPage = lazy(() => import('../features/admin/queues/QueuesPage.jsx').then((m) => ({ default: m.QueuesPage })))
const FinancialLedgerPage = lazy(() => import('../features/admin/ledger/FinancialLedgerPage.jsx').then((m) => ({ default: m.FinancialLedgerPage })))
const NotificationsPage = lazy(() => import('../features/admin/notifications/NotificationsPage.jsx').then((m) => ({ default: m.NotificationsPage })))
const DashboardPage = lazy(() => import('../features/admin/dashboard/DashboardPage.jsx').then((m) => ({ default: m.DashboardPage })))
const ReportsPage = lazy(() => import('../features/admin/reports/ReportsPage.jsx').then((m) => ({ default: m.ReportsPage })))
const PeoplePage = lazy(() => import('../features/admin/people/PeoplePage.jsx').then((m) => ({ default: m.PeoplePage })))
const AcquisitionsPage = lazy(() => import('../features/admin/acquisitions/AcquisitionsPage.jsx').then((m) => ({ default: m.AcquisitionsPage })))
const AdminProfilePage = lazy(() => import('../features/admin/profile/AdminProfilePage.jsx').then((m) => ({ default: m.AdminProfilePage })))

// Secondary Reader routes split into lazy chunks
const LoansPage = lazy(() => import('../features/reader/loans/LoansPage.jsx').then((m) => ({ default: m.LoansPage })))
const FinesPage = lazy(() => import('../features/reader/fines/FinesPage.jsx').then((m) => ({ default: m.FinesPage })))
const FineCheckoutPage = lazy(() => import('../features/reader/fines/FineCheckoutPage.jsx').then((m) => ({ default: m.FineCheckoutPage })))
const RenewalCheckoutPage = lazy(() => import('../features/reader/loans/RenewalCheckoutPage.jsx').then((m) => ({ default: m.RenewalCheckoutPage })))
const PaymentHistoryPage = lazy(() => import('../features/reader/payments/PaymentHistoryPage.jsx').then((m) => ({ default: m.PaymentHistoryPage })))
const ReservationsPage = lazy(() => import('../features/reader/reservations/ReservationsPage.jsx').then((m) => ({ default: m.ReservationsPage })))
const ReservationQueueDetailPage = lazy(() => import('../features/reader/reservations/ReservationsPage.jsx').then((m) => ({ default: m.ReservationQueueDetailPage })))
const ScanIsbnPage = lazy(() => import('../features/reader/catalog/ScanIsbnPage.jsx').then((m) => ({ default: m.ScanIsbnPage })))
const BookDetailPage = lazy(() => import('../features/reader/catalog/BookDetailPage.jsx').then((m) => ({ default: m.BookDetailPage })))
const CheckoutFlowPage = lazy(() => import('../features/reader/catalog/CheckoutFlowPage.jsx').then((m) => ({ default: m.CheckoutFlowPage })))
const ProfilePage = lazy(() => import('../features/reader/profile/ProfilePage.jsx').then((m) => ({ default: m.ProfilePage })))
const ReaderNotificationsPage = lazy(() => import('../features/reader/notifications/NotificationsPage.jsx').then((m) => ({ default: m.ReaderNotificationsPage })))
const AssistantPage = lazy(() => import('../features/reader/assistant/AssistantPage.jsx').then((m) => ({ default: m.AssistantPage })))
const SuggestionsPage = lazy(() => import('../features/reader/suggestions/SuggestionsPage.jsx').then((m) => ({ default: m.SuggestionsPage })))

const KNOWN_TOP_PATHS = new Set([
  '', 'home', 'login', 'register', 'forgot-password', 'reset-password', 'verify-email',
  'assistant', 'suggestions', 'books', 'loans', 'fines', 'wishlist', 'reservations',
  'profile', 'notifications', 'checkout', 'scan', 'admin',
])

function isUnknownAppPath(pathname) {
  if (!pathname || pathname === '/') return false
  const clean = pathname.replace(/^\/+|\/+$/g, '')
  if (!clean) return false
  const parts = clean.split('/')
  if (parts[0] === 'admin') {
    return parts.length > 1 && !VALID_ADMIN_PAGES.includes(parts[1])
  }
  return !KNOWN_TOP_PATHS.has(parts[0])
}

function ReaderScreenFallback({ children }) {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-page, #faf6f0)', padding: '20px 16px' }}>
      <div className="sh-container" style={{ maxWidth: '760px', margin: '0 auto', display: 'grid', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingBottom: '6px' }}>
          <span className="sh-skeleton" style={{ width: '36px', height: '36px', borderRadius: '10px', flexShrink: 0 }} />
          <span className="sh-skeleton" style={{ width: '160px', height: '20px' }} />
        </div>
        {children || <LoansSkeleton count={2} />}
      </div>
    </div>
  )
}

function AdminPageFallback() {
  return (
    <div style={{ display: 'grid', gap: '16px', padding: '4px 0' }} aria-busy="true" aria-label="Loading view">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
        <span className="sh-skeleton" style={{ width: '210px', height: '26px', borderRadius: '8px' }} />
        <span className="sh-skeleton" style={{ width: '120px', height: '36px', borderRadius: '10px' }} />
      </div>
      <div className="sh-skeleton-card" style={{ display: 'grid', gap: '12px', padding: '20px' }}>
        <span className="sh-skeleton" style={{ width: '100%', height: '38px', borderRadius: '10px' }} />
        <span className="sh-skeleton" style={{ width: '100%', height: '48px', borderRadius: '8px' }} />
        <span className="sh-skeleton" style={{ width: '100%', height: '48px', borderRadius: '8px' }} />
        <span className="sh-skeleton" style={{ width: '82%', height: '48px', borderRadius: '8px' }} />
      </div>
    </div>
  )
}

function AdminShellFallback() {
  return (
    <div style={{ minHeight: '100vh', background: '#faf7f2', padding: '24px' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        <AdminPageFallback />
      </div>
    </div>
  )
}

function RouteFallback() {
  return <ReaderScreenFallback />
}

const VALID_ADMIN_PAGES = ['dashboard', 'circulation', 'books', 'acquisitions', 'queues', 'people', 'money', 'reports', 'notifications', 'profile']

function getInitialAdminPage() {
  if (typeof window === 'undefined') return 'dashboard'
  const match = window.location.pathname.match(/^\/admin\/([^/]+)/)
  if (match && VALID_ADMIN_PAGES.includes(match[1])) return match[1]
  return 'dashboard'
}

function getInitialAdminProfileTab() {
  if (typeof window === 'undefined') return 'profile'
  return window.location.pathname.startsWith('/admin/profile/sessions') ? 'sessions' : 'profile'
}

function getInitialRoute() {
  if (typeof window === 'undefined') return 'login'
  const pathname = window.location.pathname
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return isUnknownAppPath(pathname) ? 'not-found' : 'forbidden'
  }
  if (isUnknownAppPath(pathname)) return 'not-found'
  const path = pathname.replace(/^\//, '')
  if (['login', 'register', 'forgot-password', 'reset-password', 'verify-email'].includes(path)) {
    return path === 'verify-email' ? 'verify-otp' : path
  }
  return 'login'
}

function getInitialReaderScreen() {
  if (typeof window === 'undefined') return 'main'
  const pathname = window.location.pathname
  if (pathname === '/assistant' || pathname.startsWith('/assistant/')) return 'assistant'
  if (pathname === '/suggestions' || pathname.startsWith('/suggestions/')) return 'suggestions'
  return 'main'
}

function ReaderWorkspace({ user, profile, onRequestLogout, onRefreshProfile }) {
  const { cartCount, wishlistIds, maxItems, renewalsPerLoan, loanDayOptions } = useCart()
  const [readerTab, setReaderTab] = useState('books')
  const [readerScreen, setReaderScreen] = useState(getInitialReaderScreen) // 'main' | 'scan' | 'book-detail' | 'checkout' | 'assistant' | 'suggestions'
  const [navStack, setNavStack] = useState([])
  const [bookReturnScreen, setBookReturnScreen] = useState('main')
  const [selectedBookId, setSelectedBookId] = useState(null)
  const [loansInitialTab, setLoansInitialTab] = useState('active')
  const [finesInitialTab, setFinesInitialTab] = useState('unpaid')
  const [wishlistSubTab, setWishlistSubTab] = useState('wishlist') // 'wishlist' | 'reservations'
  const [hasMountedReservations, setHasMountedReservations] = useState(false)
  const [profileInitialScreen, setProfileInitialScreen] = useState('overview') // 'overview' | 'membership'
  const [queueDetailBook, setQueueDetailBook] = useState(null)
  const [queueReturnScreen, setQueueReturnScreen] = useState('main')
  const [pendingFineCharges, setPendingFineCharges] = useState([])
  const [pendingRenewal, setPendingRenewal] = useState(null)
  const [notificationFilter, setNotificationFilter] = useState('all')
  const [notificationReturn, setNotificationReturn] = useState({
    tab: 'books',
    screen: 'main',
    selectedBookId: null,
    loansTab: 'active',
    finesTab: 'unpaid',
  })
  const [assistantChatId, setAssistantChatId] = useState(null)
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState('')
  const [suggestionPrefill, setSuggestionPrefill] = useState({ title: '', author: '', isbn: '', reason: '' })
  const [suggestionInitialTab, setSuggestionInitialTab] = useState('new')

  const openBook = (bookId, returnTo = 'main') => {
    setSelectedBookId(bookId)
    setBookReturnScreen(returnTo)
    setReaderScreen('book-detail')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const closeNotifications = () => {
    setReaderTab(notificationReturn.tab)
    setReaderScreen(notificationReturn.screen)
    setSelectedBookId(notificationReturn.selectedBookId)
    setLoansInitialTab(notificationReturn.loansTab)
    setFinesInitialTab(notificationReturn.finesTab)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openAssistant = (prefillPrompt = '', { freshChat = false } = {}) => {
    if (freshChat) setAssistantChatId(null)
    setAssistantInitialPrompt(prefillPrompt || '')
    setReaderScreen('assistant')
    if (typeof window !== 'undefined' && window.location.pathname !== '/assistant') {
      window.history.pushState({}, '', '/assistant')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openSuggestions = (prefill = { title: '', author: '', isbn: '', reason: '' }, { tab = 'new' } = {}) => {
    setSuggestionPrefill({
      title: prefill?.title || '',
      author: prefill?.author || '',
      isbn: prefill?.isbn || '',
      reason: prefill?.reason || '',
    })
    setSuggestionInitialTab(tab)
    setReaderScreen('suggestions')
    if (typeof window !== 'undefined' && window.location.pathname !== '/suggestions') {
      window.history.pushState({}, '', '/suggestions')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openReaderNotification = async (notification) => {
    const target = await resolveReaderNotificationLink(notification, supabase)
    if (!target) return
    if (target.kind === 'book' && target.bookId) {
      openBook(target.bookId, 'main')
      return
    }
    if (target.kind === 'suggestions') {
      openSuggestions({ title: '', author: '', isbn: '', reason: '' }, { tab: target.tab || 'history' })
      return
    }
    if (target.kind === 'reservations') {
      openWishlistSection('reservations')
      return
    }
    if (target.kind === 'loans') {
      setLoansInitialTab(target.tab || 'active')
      setFinesInitialTab(target.finesTab || 'unpaid')
      openMainTab('loans')
      return
    }
    if (target.kind === 'membership') {
      openMembershipPlans()
      return
    }
    if (target.kind === 'profile') {
      openMainTab('profile')
    }
  }

  const openMainTab = (tab) => {
    if (tab === 'notifications' && readerTab !== 'notifications') {
      setNotificationReturn({
        tab: readerTab,
        screen: readerScreen,
        selectedBookId,
        loansTab: loansInitialTab,
        finesTab: finesInitialTab,
      })
    }
    if (tab !== 'loans') {
      setLoansInitialTab('active')
      setFinesInitialTab('unpaid')
    }
    if (tab !== 'profile') {
      setProfileInitialScreen('overview')
    }
    if (tab === 'reservations') {
      setWishlistSubTab('reservations')
      setHasMountedReservations(true)
      setNavStack([])
      setReaderTab('wishlist')
      setReaderScreen('main')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    setNavStack([])
    setReaderTab(tab)
    setReaderScreen('main')
    if (typeof window !== 'undefined' && (window.location.pathname === '/assistant' || window.location.pathname === '/suggestions')) {
      window.history.pushState({}, '', '/')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openWishlistSection = (subTab = 'wishlist') => {
    setWishlistSubTab(subTab)
    if (subTab === 'reservations') setHasMountedReservations(true)
    setNavStack([])
    setReaderTab('wishlist')
    setReaderScreen('main')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openMembershipPlans = () => {
    setProfileInitialScreen('membership')
    setNavStack([])
    setReaderTab('profile')
    setReaderScreen('main')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openQueueDetail = (bookInfo, returnTo = 'main') => {
    setQueueDetailBook(bookInfo)
    setQueueReturnScreen(returnTo)
    setReaderScreen('queue-detail')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openCart = () => {
    setNavStack((prev) => [
      ...prev,
      { screen: readerScreen, tab: readerTab, bookId: selectedBookId },
    ])
    setReaderScreen('checkout')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const popNavStack = () => {
    if (navStack.length === 0) {
      openMainTab('books')
      return
    }
    const previous = navStack[navStack.length - 1]
    setNavStack((prev) => prev.slice(0, -1))
    if (previous.tab) setReaderTab(previous.tab)
    if (previous.bookId !== undefined) setSelectedBookId(previous.bookId)
    setReaderScreen(previous.screen || 'main')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openFineCheckout = (charges) => {
    setPendingFineCharges(charges || [])
    setReaderScreen('fine-checkout')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openRenewalCheckout = (renewal) => {
    setPendingRenewal(renewal || null)
    setReaderScreen('renewal-checkout')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openPaymentHistory = () => {
    setReaderScreen('payment-history')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (readerScreen === 'assistant') {
    return (
      <Suspense fallback={<ReaderScreenFallback />}>
        <AssistantPage
          user={user}
          profile={profile}
          initialChatId={assistantChatId}
          onActiveChatChange={setAssistantChatId}
          initialPrompt={assistantInitialPrompt}
          onConsumeInitialPrompt={() => setAssistantInitialPrompt('')}
          onBack={() => openMainTab('books')}
          onOpenBook={(bookId) => openBook(bookId, 'assistant')}
          onOpenCart={openCart}
          onSuggestBook={(prefill) => openSuggestions(prefill)}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'suggestions') {
    return (
      <Suspense fallback={<ReaderScreenFallback />}>
        <SuggestionsPage
          user={user}
          profile={profile}
          initialPrefill={suggestionPrefill}
          initialTab={suggestionInitialTab}
          onBack={() => openMainTab('books')}
          onOpenBook={(bookId) => openBook(bookId, 'suggestions')}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'scan') {
    return (
      <Suspense fallback={<ReaderScreenFallback />}>
        <ScanIsbnPage
          onBack={() => setReaderScreen('main')}
          onBookFound={(bookId) => openBook(bookId)}
          onSuggestIsbn={(isbn) => openSuggestions({ isbn, reason: `Scanned ISBN ${isbn} which is not currently in the library catalog.` })}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'queue-detail' && queueDetailBook) {
    return (
      <Suspense fallback={<ReaderScreenFallback><LoansSkeleton count={2} /></ReaderScreenFallback>}>
        <ReservationQueueDetailPage
          bookInfo={queueDetailBook}
          profile={profile}
          onBack={() => setReaderScreen(queueReturnScreen)}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'book-detail' && selectedBookId) {
    return (
      <Suspense fallback={<ReaderScreenFallback><BookDetailSkeleton /></ReaderScreenFallback>}>
        <BookDetailPage
          bookId={selectedBookId}
          profile={profile}
          onBack={() => setReaderScreen(bookReturnScreen)}
          onOpenCart={openCart}
          onNavigateLoans={() => openMainTab('loans')}
          onNavigateFines={() => {
            setLoansInitialTab('fines')
            openMainTab('loans')
          }}
          onNavigateWishlist={() => openWishlistSection('wishlist')}
          onNavigateReservations={() => openWishlistSection('reservations')}
          onNavigateMembership={openMembershipPlans}
          onOpenQueueDetail={(info) => openQueueDetail(info, 'book-detail')}
          onSuggestBook={(prefill) => openSuggestions(prefill)}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'payment-history') {
    return (
      <Suspense fallback={<ReaderScreenFallback><ReceiptListSkeleton /></ReaderScreenFallback>}>
        <PaymentHistoryPage
          profile={profile}
          user={user}
          onBack={() => {
            setReaderTab('loans')
            setReaderScreen('main')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'fine-checkout') {
    return (
      <Suspense fallback={<ReaderScreenFallback><FinesSkeleton count={2} /></ReaderScreenFallback>}>
        <FineCheckoutPage
          charges={pendingFineCharges}
          profile={profile}
          user={user}
          onBack={() => {
            setLoansInitialTab('fines')
            setFinesInitialTab('unpaid')
            setReaderTab('loans')
            setReaderScreen('main')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onProfileRefresh={onRefreshProfile}
          onViewPaidReceipts={() => {
            setPendingFineCharges([])
            setLoansInitialTab('fines')
            setFinesInitialTab('history')
            setReaderTab('loans')
            setReaderScreen('main')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onBackToHome={() => {
            setPendingFineCharges([])
            openMainTab('books')
          }}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'renewal-checkout') {
    return (
      <Suspense fallback={<ReaderScreenFallback><LoansSkeleton count={2} /></ReaderScreenFallback>}>
        <RenewalCheckoutPage
          renewal={pendingRenewal}
          profile={profile}
          user={user}
          onBack={() => {
            setPendingRenewal(null)
            setLoansInitialTab('active')
            setReaderTab('loans')
            setReaderScreen('main')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onProfileRefresh={onRefreshProfile}
          onBackToLoans={() => {
            setPendingRenewal(null)
            setLoansInitialTab('active')
            setReaderTab('loans')
            setReaderScreen('main')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onViewPaymentHistory={() => {
            setPendingRenewal(null)
            openPaymentHistory()
          }}
        />
      </Suspense>
    )
  }

  if (readerScreen === 'checkout') {
    return (
      <Suspense fallback={<ReaderScreenFallback><LoansSkeleton count={2} /></ReaderScreenFallback>}>
        <CheckoutFlowPage
          profile={profile}
          user={user}
          onBack={popNavStack}
          onBackToCatalog={() => openMainTab('books')}
          onGoToLoans={() => openMainTab('loans')}
          onGoToFines={() => {
            setLoansInitialTab('fines')
            openMainTab('loans')
          }}
        />
      </Suspense>
    )
  }

  return (
    <ReaderLayout
      activeTab={readerTab}
      onSelectTab={openMainTab}
      profile={profile}
      cartCount={cartCount}
      wishlistCount={wishlistIds.length}
      onOpenCart={openCart}
      onOpenPaymentHistory={openPaymentHistory}
      onOpenSuggestions={() => openSuggestions({ title: '', author: '', isbn: '', reason: '' })}
      onOpenNotification={openReaderNotification}
      onLogout={onRequestLogout}
      onNotificationsBack={closeNotifications}
    >
      {readerTab === 'books' && (
        <CataloguePage
          profile={profile}
          mode="discover"
          onOpenBook={openBook}
          onOpenScan={() => setReaderScreen('scan')}
          onOpenAssistant={openAssistant}
          onOpenSuggestions={openSuggestions}
        />
      )}

      {(readerTab === 'wishlist' || readerTab === 'reservations') && (
        <div className="sh-container sh-wr-page">
          <div
            className="sh-wr-segmented"
            data-active={wishlistSubTab}
            role="tablist"
            aria-label="Wishlist and Reservation sections"
          >
            <span className="sh-wr-seg-thumb" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={wishlistSubTab === 'wishlist'}
              className={`sh-wr-seg-btn ${wishlistSubTab === 'wishlist' ? 'active' : ''}`}
              onClick={() => setWishlistSubTab('wishlist')}
            >
              <span>Wishlist</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={wishlistSubTab === 'reservations'}
              className={`sh-wr-seg-btn ${wishlistSubTab === 'reservations' ? 'active' : ''}`}
              onClick={() => {
                setHasMountedReservations(true)
                setWishlistSubTab('reservations')
              }}
            >
              <span>Reservation Queue</span>
            </button>
          </div>

          <div hidden={wishlistSubTab !== 'wishlist'}>
            <CataloguePage
              profile={profile}
              mode="wishlist"
              embedded
              onOpenBook={openBook}
              onOpenScan={() => setReaderScreen('scan')}
            />
          </div>

          {(hasMountedReservations || wishlistSubTab === 'reservations') && (
            <div hidden={wishlistSubTab !== 'reservations'}>
              <Suspense fallback={null}>
                <ReservationsPage
                  profile={profile}
                  onOpenBook={openBook}
                  onOpenQueue={(info) => openQueueDetail(info, 'main')}
                  onOpenMembership={openMembershipPlans}
                  onSwitchToWishlist={() => setWishlistSubTab('wishlist')}
                  onBrowseCatalog={() => openMainTab('books')}
                />
              </Suspense>
            </div>
          )}
        </div>
      )}

      {readerTab === 'loans' && (
        <div className="sh-container my-loans-container">
          <Suspense fallback={<LoansSkeleton count={2} />}>
            <LoansPage
              maxItems={maxItems}
              renewalsPerLoan={renewalsPerLoan}
              renewalDays={Math.max(...(loanDayOptions || [7]))}
              initialTab={loansInitialTab}
              finesInitialTab={finesInitialTab}
              onTabChange={setLoansInitialTab}
              onFinesTabChange={setFinesInitialTab}
              profile={profile}
              user={user}
              onProfileRefresh={onRefreshProfile}
              onStartFineCheckout={openFineCheckout}
              onStartRenewalCheckout={openRenewalCheckout}
            />
          </Suspense>
        </div>
      )}

      {readerTab === 'fines' && (
        <div className="sh-container">
          <Suspense fallback={<FinesSkeleton count={3} />}>
            <FinesPage
              profile={profile}
              user={user}
              onProfileRefresh={onRefreshProfile}
              onStartFineCheckout={openFineCheckout}
            />
          </Suspense>
        </div>
      )}

      {readerTab === 'notifications' && (
        <Suspense fallback={<div className="sh-container my-loans-container"><NotificationsSkeleton count={4} /></div>}>
          <ReaderNotificationsPage
            user={user}
            initialFilter={notificationFilter}
            onFilterChange={setNotificationFilter}
            onOpenNotification={openReaderNotification}
          />
        </Suspense>
      )}

      {readerTab === 'profile' && (
        <Suspense fallback={<div className="sh-container my-loans-container"><LoansSkeleton count={2} /></div>}>
          <ProfilePage
            key={profileInitialScreen}
            user={user}
            profile={profile}
            initialScreen={profileInitialScreen}
            onRefreshProfile={onRefreshProfile}
            onLogout={onRequestLogout}
          />
        </Suspense>
      )}
    </ReaderLayout>
  )
}

function App() {
  const { user, profile, loading, isPasswordRecovery, logout, refreshProfile } = useAuth()
  const [currentRoute, setCurrentRoute] = useState(getInitialRoute)
  const [registeredEmail, setRegisteredEmail] = useState('')
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [adminPage, setAdminPage] = useState(getInitialAdminPage)
  const [adminProfileTab, setAdminProfileTab] = useState(getInitialAdminProfileTab)
  const [booksInitialTab, setBooksInitialTab] = useState('catalog')
  const [focusStudentId, setFocusStudentId] = useState(null)
  const [focusPeopleFilter, setFocusPeopleFilter] = useState(null)
  const [focusBatchId, setFocusBatchId] = useState(null)

  const navigate = (route, params = {}) => {
    if (params.email) setRegisteredEmail(params.email)
    setCurrentRoute(route)
    window.history.pushState({}, '', `/${route}`)
  }

  const navigateAdmin = (page, options = {}) => {
    if (page === 'books') {
      setBooksInitialTab(options.tab || 'catalog')
    }
    if (page === 'profile') {
      setAdminProfileTab(options.tab || 'profile')
    }
    if (page === 'people') {
      setFocusStudentId(options.studentId || null)
      setFocusPeopleFilter(options.statusFilter || null)
    }
    if (page === 'acquisitions') {
      setFocusBatchId(options.batchId || null)
    }
    setAdminPage(page)
    if (typeof window !== 'undefined') {
      const nextUrl = page === 'profile' && options.tab === 'sessions'
        ? '/admin/profile/sessions'
        : `/admin/${page}`
      window.history.pushState({}, '', nextUrl)
    }
  }

  const handleSignOut = async () => {
    setShowLogoutConfirm(false)
    await logout()
    setAdminPage('circulation')
    setCurrentRoute('login')
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/login')
    }
  }

  useEffect(() => {
    const onPopState = () => {
      const pathname = window.location.pathname
      const match = pathname.match(/^\/admin\/([^/]+)/)
      if (match && VALID_ADMIN_PAGES.includes(match[1])) {
        setAdminPage(match[1])
      } else {
        setCurrentRoute(getInitialRoute())
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  if (loading) {
    const isAdminPath = typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
    if (isAdminPath) {
      return <AdminShellFallback />
    }
    return <ReaderScreenFallback />
  }

  // BUG-01 fix (UC-03): Recovery links create a temporary Supabase session,
  // so password recovery MUST take precedence over normal authenticated routing.
  if (isPasswordRecovery) {
    return <ResetPasswordPage onNavigate={navigate} />
  }

  // 1. Authenticated User Experience (FR-AUTH-03 & Role Routing)
  if (user) {
    // If user's account is pending verification, gate to verification screen (FR-AUTH-02)
    if (profile?.status === 'pending_verification') {
      return (
        <VerifyOtpPage
          email={profile.email || user.email}
          onNavigate={navigate}
          onVerified={() => navigate('success')}
        />
      )
    }

    if (profile?.status === 'inactive') {
      return (
        <div className="auth-viewport" style={{ alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <section className="sh-card" role="alert" style={{ maxWidth: '480px', textAlign: 'center' }}>
            <h1 style={{ color: '#241e19' }}>Account inactive</h1>
            <p>Please contact the library for assistance.</p>
            <button type="button" className="auth-btn-primary" onClick={logout}>Sign Out</button>
          </section>
        </div>
      )
    }

    if (currentRoute === 'not-found') {
      return (
        <div className="auth-viewport" style={{ alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <section className="sh-card" role="alert" style={{ maxWidth: '480px', textAlign: 'center' }}>
            <h1 style={{ color: '#241e19' }}>404 — Page not found</h1>
            <p>The page you requested does not exist in ShelfHelp.</p>
            <button
              type="button"
              className="auth-btn-primary"
              onClick={() => {
                if (typeof window !== 'undefined') window.history.replaceState({}, '', profile?.role === 'admin' ? '/admin/dashboard' : '/')
                navigate('home')
              }}
            >
              Return to ShelfHelp
            </button>
          </section>
        </div>
      )
    }

    if (currentRoute === 'forbidden' && profile?.role !== 'admin') {
      return (
        <div className="auth-viewport" style={{ alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <section className="sh-card" role="alert" style={{ maxWidth: '480px', textAlign: 'center' }}>
            <h1 style={{ color: '#241e19' }}>403 — Access denied</h1>
            <p>You do not have permission to access the administration area.</p>
            <button type="button" className="auth-btn-primary" onClick={() => navigate('home')}>Return to ShelfHelp</button>
          </section>
        </div>
      )
    }

    // 1A. Admin Experience (All Admin UCs wired)
    if (profile?.role === 'admin') {
      return (
        <Suspense fallback={<AdminShellFallback />}>
          <AdminLayout
            activePage={adminPage}
            onNavigate={navigateAdmin}
            user={user}
            profile={profile}
            onLogout={() => setShowLogoutConfirm(true)}
          >
            <Suspense fallback={<AdminPageFallback />}>
              {adminPage === 'dashboard' && <DashboardPage onNavigate={navigateAdmin} />}
              {adminPage === 'circulation' && (
                <CirculationPage
                  profile={profile}
                  onOpenBooksHistory={() => navigateAdmin('books', { tab: 'history' })}
                  onOpenBooksCopies={() => navigateAdmin('books', { tab: 'copies' })}
                  onOpenMoney={() => navigateAdmin('money')}
                />
              )}
              {adminPage === 'books' && (
                <BooksPage
                  key={booksInitialTab}
                  initialTab={booksInitialTab}
                  onOpenBatch={(batchId) => navigateAdmin('acquisitions', { batchId })}
                />
              )}
              {adminPage === 'acquisitions' && <AcquisitionsPage key={focusBatchId || 'acq'} initialBatchId={focusBatchId} />}
              {adminPage === 'queues' && (
                <QueuesPage onOpenStudent={(studentId) => navigateAdmin('people', { studentId })} />
              )}
              {adminPage === 'people' && (
                <PeoplePage
                  key={`${focusStudentId || 'people'}:${focusPeopleFilter || 'all'}`}
                  initialStudentId={focusStudentId}
                  initialStatusFilter={focusPeopleFilter}
                />
              )}
              {adminPage === 'money' && <FinancialLedgerPage profile={profile} />}
              {adminPage === 'reports' && <ReportsPage profile={profile} />}
              {adminPage === 'notifications' && (
                <NotificationsPage user={user} profile={profile} onNavigate={navigateAdmin} />
              )}
              {adminPage === 'profile' && (
                <AdminProfilePage
                  user={user}
                  profile={profile}
                  initialTab={adminProfileTab}
                  onProfileChange={refreshProfile}
                  onLogout={() => setShowLogoutConfirm(true)}
                />
              )}
            </Suspense>
          </AdminLayout>

          {showLogoutConfirm && (
            <AuthConfirmModal
              title="Confirm sign out"
              subtitle="Are you sure you want to sign out?"
              confirmText="Sign Out"
              cancelText="Stay Signed In"
              onConfirm={handleSignOut}
              onCancel={() => setShowLogoutConfirm(false)}
            />
          )}
        </Suspense>
      )
    }

    // 1B. Student / Reader Experience (Figma 002 Catalog/Detail/Scan + 004 Cart/Checkout)
    return (
      <CartProvider user={user}>
        <ReaderWorkspace
          user={user}
          profile={profile}
          onRequestLogout={() => setShowLogoutConfirm(true)}
          onRefreshProfile={refreshProfile}
        />

        {showLogoutConfirm && (
          <AuthConfirmModal
            title="Confirm sign out"
            subtitle="Are you sure you want to sign out?"
            confirmText="Sign Out"
            cancelText="Stay Signed In"
            onConfirm={handleSignOut}
            onCancel={() => setShowLogoutConfirm(false)}
          />
        )}
      </CartProvider>
    )
  }

  // 2. Unauthenticated Auth Flows (Matching 8 Figma Mockups)
  switch (currentRoute) {
    case 'register':
      return (
        <RegisterPage
          onNavigate={navigate}
          onRegistered={(em) => navigate('verify-otp', { email: em })}
        />
      )

    case 'forgot-password':
      return <ForgotPasswordPage onNavigate={navigate} />

    case 'verify-otp':
      return (
        <VerifyOtpPage
          email={registeredEmail || user?.email || ''}
          onNavigate={navigate}
          onVerified={() => navigate('success')}
        />
      )

    case 'reset-password':
      return <ResetPasswordPage onNavigate={navigate} />

    case 'success':
      return (
        <AuthSuccessModal
          title="Registration Completed"
          subtitle="Welcome to ShelfHelp!"
          buttonText="Back to Home"
          onAction={() => navigate('login')}
        />
      )

    case 'error':
      return (
        <AuthErrorModal
          title="Something went wrong"
          subtitle="Please try again later"
          buttonText="Try Again"
          onAction={() => navigate('login')}
        />
      )

    case 'not-found':
      return (
        <div className="auth-viewport" style={{ alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <section className="sh-card" role="alert" style={{ maxWidth: '480px', textAlign: 'center' }}>
            <h1 style={{ color: '#241e19' }}>404 — Page not found</h1>
            <p>The page you requested does not exist in ShelfHelp.</p>
            <button
              type="button"
              className="auth-btn-primary"
              onClick={() => {
                if (typeof window !== 'undefined') window.history.replaceState({}, '', '/login')
                navigate('login')
              }}
            >
              Go to Sign In
            </button>
          </section>
        </div>
      )

    case 'login':
    default:
      return <LoginPage onNavigate={navigate} />
  }
}

function AppWithBoundaries() {
  return (
    <ErrorBoundary>
      <OfflineBanner />
      <Suspense fallback={<RouteFallback />}>
        <App />
      </Suspense>
    </ErrorBoundary>
  )
}

export default AppWithBoundaries
