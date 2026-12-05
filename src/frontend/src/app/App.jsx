import { useEffect, useState } from 'react'
import '../App.css'
import '../features/auth/auth.css'
import { useAuth } from '../features/auth/AuthContext.jsx'
import { LoginPage } from '../features/auth/LoginPage.jsx'
import { RegisterPage } from '../features/auth/RegisterPage.jsx'
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage.jsx'
import { VerifyOtpPage } from '../features/auth/VerifyOtpPage.jsx'
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage.jsx'
import { AuthSuccessModal, AuthErrorModal, AuthConfirmModal } from '../features/auth/components/AuthModals.jsx'
import { AdminLayout } from '../features/admin/components/AdminLayout.jsx'
import { CirculationPage } from '../features/admin/circulation/CirculationPage.jsx'
import { BooksPage } from '../features/admin/books/BooksPage.jsx'
import { QueuesPage } from '../features/admin/queues/QueuesPage.jsx'
import { FinancialLedgerPage } from '../features/admin/ledger/FinancialLedgerPage.jsx'
import { ReaderLayout } from '../features/reader/components/ReaderLayout.jsx'
import { LoansPage } from '../features/reader/loans/LoansPage.jsx'
import { FinesPage } from '../features/reader/fines/FinesPage.jsx'
import { ReservationsPage } from '../features/reader/reservations/ReservationsPage.jsx'
import { CartProvider } from '../features/reader/catalog/CartProvider.jsx'
import { useCart } from '../features/reader/catalog/useCart.js'
import { CataloguePage } from '../features/reader/catalog/CataloguePage.jsx'
import { ScanIsbnPage } from '../features/reader/catalog/ScanIsbnPage.jsx'
import { BookDetailPage } from '../features/reader/catalog/BookDetailPage.jsx'
import { CheckoutFlowPage } from '../features/reader/catalog/CheckoutFlowPage.jsx'
import { AssistantPage } from '../features/reader/assistant/AssistantPage.jsx'

const VALID_ADMIN_PAGES = ['dashboard', 'circulation', 'books', 'acquisitions', 'queues', 'people', 'money', 'reports']

function getInitialAdminPage() {
  if (typeof window === 'undefined') return 'circulation'
  const match = window.location.pathname.match(/^\/admin\/([^/]+)/)
  if (match && VALID_ADMIN_PAGES.includes(match[1])) return match[1]
  return 'circulation'
}

function getInitialRoute() {
  if (typeof window === 'undefined') return 'login'
  const pathname = window.location.pathname
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return 'forbidden'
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

function ReaderWorkspace({ user, profile, onRequestLogout }) {
  const { cartCount, wishlistIds, activeLoansCount, maxItems } = useCart()
  const [readerTab, setReaderTab] = useState('books')
  const [readerScreen, setReaderScreen] = useState(getInitialReaderScreen) // 'main' | 'scan' | 'book-detail' | 'checkout' | 'assistant' | 'suggestions'
  const [navStack, setNavStack] = useState([])
  const [bookReturnScreen, setBookReturnScreen] = useState('main')
  const [selectedBookId, setSelectedBookId] = useState(null)
  const [assistantChatId, setAssistantChatId] = useState(null)
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState('')
  const [suggestionPrefill, setSuggestionPrefill] = useState({ title: '', reason: '' })

  const openBook = (bookId, returnTo = 'main') => {
    setSelectedBookId(bookId)
    setBookReturnScreen(returnTo)
    setReaderScreen('book-detail')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openAssistant = (prefillPrompt = '') => {
    if (prefillPrompt) setAssistantInitialPrompt(prefillPrompt)
    setReaderScreen('assistant')
    if (typeof window !== 'undefined' && window.location.pathname !== '/assistant') {
      window.history.pushState({}, '', '/assistant')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openSuggestions = (prefill = { title: '', reason: '' }) => {
    setSuggestionPrefill({
      title: prefill?.title || '',
      reason: prefill?.reason || '',
    })
    setReaderScreen('suggestions')
    if (typeof window !== 'undefined' && window.location.pathname !== '/suggestions') {
      window.history.pushState({}, '', '/suggestions')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openMainTab = (tab) => {
    setNavStack([])
    setReaderTab(tab)
    setReaderScreen('main')
    if (typeof window !== 'undefined' && (window.location.pathname === '/assistant' || window.location.pathname === '/suggestions')) {
      window.history.pushState({}, '', '/')
    }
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

  if (readerScreen === 'assistant') {
    return (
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
    )
  }

  if (readerScreen === 'suggestions') {
    return (
      <div className="sh-app-shell">
        <div className="sh-container sh-container-narrow" style={{ paddingTop: '28px' }}>
          <div className="sh-card">
            <h2 style={{ margin: '0 0 8px', fontSize: '20px', color: '#241e19' }}>Suggest a Book to the Library</h2>
            <p style={{ margin: '0 0 16px', fontSize: '13.5px', color: '#6b6056', lineHeight: 1.5 }}>
              The full Book Suggestions workflow (UC-16) will be connected here. Your research context from ShelfHelp AI has been prefilled below:
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '18px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Book Title / Topic
                <input
                  type="text"
                  value={suggestionPrefill.title}
                  onChange={(e) => setSuggestionPrefill((p) => ({ ...p, title: e.target.value }))}
                  style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #d6cac0', fontSize: '14px' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Reason
                <textarea
                  rows={3}
                  value={suggestionPrefill.reason}
                  onChange={(e) => setSuggestionPrefill((p) => ({ ...p, reason: e.target.value }))}
                  style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #d6cac0', fontSize: '14px', fontFamily: 'inherit' }}
                />
              </label>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="sh-btn-primary" onClick={() => openAssistant('')}>
                Back to ShelfHelp AI
              </button>
              <button type="button" className="sh-btn-outline" onClick={() => openMainTab('books')}>
                Back to Catalog
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (readerScreen === 'scan') {
    return (
      <ScanIsbnPage
        onBack={() => setReaderScreen('main')}
        onBookFound={(bookId) => openBook(bookId)}
      />
    )
  }

  if (readerScreen === 'book-detail' && selectedBookId) {
    return (
      <BookDetailPage
        bookId={selectedBookId}
        profile={profile}
        onBack={() => setReaderScreen(bookReturnScreen)}
        onOpenCart={openCart}
        onNavigateLoans={() => openMainTab('loans')}
        onNavigateFines={() => openMainTab('fines')}
        onNavigateWishlist={() => openMainTab('wishlist')}
      />
    )
  }

  if (readerScreen === 'checkout') {
    return (
      <CheckoutFlowPage
        profile={profile}
        user={user}
        onBack={popNavStack}
        onBackToCatalog={() => openMainTab('books')}
        onGoToLoans={() => openMainTab('loans')}
        onGoToFines={() => openMainTab('fines')}
      />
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
    >
      {readerTab === 'books' && (
        <CataloguePage
          profile={profile}
          mode="discover"
          onOpenBook={openBook}
          onOpenScan={() => setReaderScreen('scan')}
          onOpenAssistant={openAssistant}
        />
      )}

      {readerTab === 'wishlist' && (
        <CataloguePage
          profile={profile}
          mode="wishlist"
          onOpenBook={openBook}
          onOpenScan={() => setReaderScreen('scan')}
        />
      )}

      {readerTab === 'loans' && (
        <div className="sh-container my-loans-container">
          <LoansPage
            maxItems={maxItems}
            profile={profile}
            onProfileRefresh={() => window.location.reload()}
          />
        </div>
      )}

      {readerTab === 'fines' && (
        <div className="sh-container">
          <FinesPage profile={profile} onProfileRefresh={() => window.location.reload()} />
        </div>
      )}

      {readerTab === 'reservations' && (
        <div className="sh-container">
          <ReservationsPage />
        </div>
      )}

      {readerTab === 'profile' && (
        <div className="sh-container sh-container-narrow">
          <div className="sh-card">
            <h2 style={{ margin: '0 0 14px', fontSize: '19px', color: '#241e19' }}>Patron Profile</h2>
            <div className="sh-pub-grid" style={{ marginBottom: '16px' }}>
              <div className="sh-pub-item">
                <small>Full Name</small>
                <strong>{profile?.full_name || 'Student Reader'}</strong>
              </div>
              <div className="sh-pub-item">
                <small>Student ID</small>
                <strong>{profile?.student_id || 'N/A'}</strong>
              </div>
              <div className="sh-pub-item">
                <small>Email</small>
                <strong>{profile?.email || user?.email}</strong>
              </div>
              <div className="sh-pub-item">
                <small>Faculty</small>
                <strong>{profile?.faculty || 'VNUHCM-US'}</strong>
              </div>
              <div className="sh-pub-item">
                <small>Borrowing Quota</small>
                <strong>
                  {activeLoansCount} / {maxItems} Active Items
                </strong>
              </div>
              <div className="sh-pub-item">
                <small>Outstanding Debt</small>
                <strong style={{ color: (profile?.debt_outstanding || 0) > 0 ? '#c5221f' : '#2e6930' }}>
                  {(profile?.debt_outstanding || 0).toLocaleString('vi-VN')}₫
                </strong>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" className="sh-btn-outline" style={{ flex: 1 }} onClick={() => openMainTab('reservations')}>
                Reservations
              </button>
              <button type="button" className="sh-btn-outline" style={{ flex: 1 }} onClick={() => openMainTab('fines')}>
                Payment History &amp; Fines
              </button>
              <button
                type="button"
                className="sh-btn-primary"
                style={{ width: '100%', background: '#c85a3e' }}
                onClick={onRequestLogout}
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </ReaderLayout>
  )
}

function App() {
  const { user, profile, loading, logout } = useAuth()
  const [currentRoute, setCurrentRoute] = useState(getInitialRoute)
  const [registeredEmail, setRegisteredEmail] = useState('')
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [adminPage, setAdminPage] = useState(getInitialAdminPage)

  const navigate = (route, params = {}) => {
    if (params.email) setRegisteredEmail(params.email)
    setCurrentRoute(route)
    window.history.pushState({}, '', `/${route}`)
  }

  const navigateAdmin = (page) => {
    setAdminPage(page)
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/admin/${page}`)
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
    return (
      <div className="auth-viewport" style={{ alignItems: 'center' }}>
        <p style={{ color: '#6e665e', fontWeight: 500 }}>Loading ShelfHelp...</p>
      </div>
    )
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

    // 1A. Admin Experience (Books, Circulation, Queues, Money)
    if (profile?.role === 'admin') {
      return (
        <>
          <AdminLayout
            activePage={adminPage}
            onNavigate={navigateAdmin}
            user={user}
            profile={profile}
            onLogout={() => setShowLogoutConfirm(true)}
          >
            {adminPage === 'circulation' && <CirculationPage profile={profile} />}
            {adminPage === 'books' && <BooksPage />}
            {adminPage === 'queues' && <QueuesPage />}
            {adminPage === 'money' && <FinancialLedgerPage />}
            {!['books', 'circulation', 'queues', 'money'].includes(adminPage) && (
              <div style={{ textAlign: 'center', padding: '60px 0', color: '#72685e' }}>
                <h2 style={{ color: '#241e19' }}>{adminPage.toUpperCase()} screen is under development</h2>
                <p>
                  Please select <strong>Books</strong>, <strong>Circulation</strong>, <strong>Queues &amp; Holds</strong>, or{' '}
                  <strong>Money</strong> from the left menu.
                </p>
              </div>
            )}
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
        </>
      )
    }

    // 1B. Student / Reader Experience (Figma 002 Catalog/Detail/Scan + 004 Cart/Checkout)
    return (
      <CartProvider user={user}>
        <ReaderWorkspace
          user={user}
          profile={profile}
          onRequestLogout={() => setShowLogoutConfirm(true)}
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

    case 'login':
    default:
      return <LoginPage onNavigate={navigate} />
  }
}

export default App
