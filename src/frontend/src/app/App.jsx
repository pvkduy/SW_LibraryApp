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
import { NotificationsPage } from '../features/admin/notifications/NotificationsPage.jsx'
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
import { ProfilePage } from '../features/reader/profile/ProfilePage.jsx'
import { ReaderNotificationsPage } from '../features/reader/notifications/NotificationsPage.jsx'

const VALID_ADMIN_PAGES = ['dashboard', 'circulation', 'books', 'acquisitions', 'queues', 'people', 'money', 'reports', 'notifications']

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

function ReaderWorkspace({ user, profile, onRequestLogout, onRefreshProfile }) {
  const { cartCount, wishlistIds, maxItems, renewalsPerLoan, loanDayOptions } = useCart()
  const [readerTab, setReaderTab] = useState('books')
  const [readerScreen, setReaderScreen] = useState('main') // 'main' | 'scan' | 'book-detail' | 'checkout'
  const [selectedBookId, setSelectedBookId] = useState(null)
  const [cartReturnTab, setCartReturnTab] = useState('books')
  const [cartReturnScreen, setCartReturnScreen] = useState('main')
  const [loansInitialTab, setLoansInitialTab] = useState('active')
  const [finesInitialTab, setFinesInitialTab] = useState('unpaid')
  const [notificationFilter, setNotificationFilter] = useState('all')
  const [notificationReturn, setNotificationReturn] = useState({
    tab: 'books',
    screen: 'main',
    selectedBookId: null,
    loansTab: 'active',
    finesTab: 'unpaid',
  })

  const openCart = () => {
    setCartReturnTab(readerTab)
    setCartReturnScreen(readerScreen)
    setReaderScreen('checkout')
  }

  const closeCart = () => {
    setReaderTab(cartReturnTab)
    setReaderScreen(cartReturnScreen)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openBook = (bookId) => {
    setSelectedBookId(bookId)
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

    setReaderTab(tab)
    setReaderScreen('main')
    window.scrollTo({ top: 0, behavior: 'smooth' })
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
        onBack={() => setReaderScreen('main')}
        onOpenCart={openCart}
        onNavigateLoans={() => openMainTab('loans')}
        onNavigateFines={() => {
          setLoansInitialTab('fines')
          openMainTab('loans')
        }}
        onNavigateWishlist={() => openMainTab('wishlist')}
      />
    )
  }

  if (readerScreen === 'checkout') {
    return (
      <CheckoutFlowPage
        profile={profile}
        user={user}
        onBackToCatalog={closeCart}
        onGoToLoans={() => openMainTab('loans')}
        onGoToFines={() => {
          setLoansInitialTab('fines')
          openMainTab('loans')
        }}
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
      onLogout={onRequestLogout}
      onNotificationsBack={closeNotifications}
    >
      {readerTab === 'books' && (
        <CataloguePage
          profile={profile}
          mode="discover"
          onOpenBook={openBook}
          onOpenScan={() => setReaderScreen('scan')}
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
            key={loansInitialTab}
            maxItems={maxItems}
            renewalsPerLoan={renewalsPerLoan}
            renewalDays={Math.max(...(loanDayOptions || [7]))}
            initialTab={loansInitialTab}
            finesInitialTab={finesInitialTab}
            onTabChange={setLoansInitialTab}
            onFinesTabChange={setFinesInitialTab}
            profile={profile}
            onProfileRefresh={onRefreshProfile}
          />
        </div>
      )}

      {readerTab === 'fines' && (
        <div className="sh-container">
          <FinesPage profile={profile} onProfileRefresh={onRefreshProfile} />
        </div>
      )}

      {readerTab === 'reservations' && (
        <div className="sh-container">
          <ReservationsPage />
        </div>
      )}

      {readerTab === 'notifications' && (
        <ReaderNotificationsPage
          user={user}
          initialFilter={notificationFilter}
          onFilterChange={setNotificationFilter}
        />
      )}

      {readerTab === 'profile' && (
        <ProfilePage
          user={user}
          profile={profile}
          onRefreshProfile={onRefreshProfile}
          onLogout={onRequestLogout}
        />
      )}
    </ReaderLayout>
  )
}

function App() {
  const { user, profile, loading, logout, refreshProfile } = useAuth()
  const [currentRoute, setCurrentRoute] = useState(getInitialRoute)
  const [registeredEmail, setRegisteredEmail] = useState('')
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [adminPage, setAdminPage] = useState(getInitialAdminPage)
  const [booksInitialTab, setBooksInitialTab] = useState('catalog')

  const navigate = (route, params = {}) => {
    if (params.email) setRegisteredEmail(params.email)
    setCurrentRoute(route)
    window.history.pushState({}, '', `/${route}`)
  }

  const navigateAdmin = (page, options = {}) => {
    if (page === 'books') {
      setBooksInitialTab(options.tab || 'catalog')
    }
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
            {adminPage === 'circulation' && (
              <CirculationPage
                profile={profile}
                onOpenBooksHistory={() => navigateAdmin('books', { tab: 'history' })}
              />
            )}
            {adminPage === 'books' && <BooksPage key={booksInitialTab} initialTab={booksInitialTab} />}
            {adminPage === 'queues' && <QueuesPage />}
            {adminPage === 'money' && <FinancialLedgerPage />}
            {adminPage === 'notifications' && <NotificationsPage user={user} profile={profile} />}
            {!['books', 'circulation', 'queues', 'money', 'notifications'].includes(adminPage) && (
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

    case 'login':
    default:
      return <LoginPage onNavigate={navigate} />
  }
}

export default App
