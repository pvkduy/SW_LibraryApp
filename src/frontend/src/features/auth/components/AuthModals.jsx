import { CheckIcon, CloseIcon, LogoutIcon } from './AuthIcons.jsx'
import '../auth.css'

export function AuthConfirmModal({
  title = 'Confirm sign out',
  subtitle = 'Are you sure you want to end this session?',
  confirmText = 'Sign Out',
  cancelText = 'Stay Signed In',
  onConfirm,
  onCancel,
}) {
  return (
    <div className="auth-modal-overlay" onClick={onCancel} role="dialog" aria-modal="true">
      <div
        className="auth-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '380px', padding: '32px 24px 28px' }}
      >
        <div className="auth-modal-icon-badge warning" style={{ width: '64px', height: '64px', marginBottom: '16px' }}>
          <LogoutIcon size={28} />
        </div>
        <h2 className="auth-title" style={{ fontSize: '20px', marginBottom: '8px' }}>{title}</h2>
        <p className="auth-subtitle" style={{ marginBottom: '24px', fontSize: '13.5px' }}>{subtitle}</p>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            type="button"
            className="auth-btn-secondary"
            style={{ marginTop: 0, flex: 1, height: '42px', fontSize: '14px' }}
            onClick={onCancel}
          >
            {cancelText}
          </button>
          <button
            type="button"
            className="auth-btn-primary"
            style={{ marginTop: 0, flex: 1, height: '42px', fontSize: '14px', backgroundColor: 'var(--error-red)' }}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}

function getActionClass(variant) {
  if (variant === 'secondary') return 'auth-btn-secondary'
  if (variant === 'danger') return 'auth-btn-danger'
  return 'auth-btn-primary'
}

function StatusCard({
  variant,
  title,
  subtitle,
  buttonText,
  onAction,
  buttonDisabled = false,
  actions,
  children,
  cardMaxWidth,
  embedded = false,
}) {
  const card = (
    <div
      className="auth-modal-card"
      style={cardMaxWidth ? { maxWidth: cardMaxWidth } : undefined}
      role={variant === 'error' ? 'alert' : 'status'}
    >
      <div className={`auth-modal-icon-badge ${variant}`}>
        <span className="auth-modal-icon-core">
          {variant === 'success' ? <CheckIcon size={22} /> : <CloseIcon size={22} />}
        </span>
      </div>
      <h2 className="auth-title">{title}</h2>
      <p className="auth-subtitle">{subtitle}</p>
      {children}

      {Array.isArray(actions) && actions.length > 0 ? (
        <div className="auth-modal-actions">
          {actions.map((action, idx) => (
            <button
              key={action.key || `${action.label}-${idx}`}
              type="button"
              className={getActionClass(action.variant)}
              disabled={action.disabled}
              onClick={action.onClick}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          className="auth-btn-primary"
          disabled={buttonDisabled}
          onClick={onAction}
        >
          {buttonText}
        </button>
      )}
    </div>
  )

  if (embedded) {
    return <div className="auth-status-embedded">{card}</div>
  }

  return <div className="auth-viewport">{card}</div>
}

export function AuthSuccessModal({
  title = 'Registration Completed',
  subtitle = 'Welcome to ShelfHelp!',
  buttonText = 'Back to Home',
  onAction,
  buttonDisabled = false,
  actions,
  children,
  cardMaxWidth,
  embedded = false,
}) {
  return (
    <StatusCard
      variant="success"
      title={title}
      subtitle={subtitle}
      buttonText={buttonText}
      onAction={onAction}
      buttonDisabled={buttonDisabled}
      actions={actions}
      cardMaxWidth={cardMaxWidth}
      embedded={embedded}
    >
      {children}
    </StatusCard>
  )
}

export function AuthErrorModal({
  title = 'Something went wrong',
  subtitle = 'Please try again later',
  buttonText = 'Try Again',
  onAction,
  buttonDisabled = false,
  actions,
  children,
  cardMaxWidth,
  embedded = false,
}) {
  return (
    <StatusCard
      variant="error"
      title={title}
      subtitle={subtitle}
      buttonText={buttonText}
      onAction={onAction}
      buttonDisabled={buttonDisabled}
      actions={actions}
      cardMaxWidth={cardMaxWidth}
      embedded={embedded}
    >
      {children}
    </StatusCard>
  )
}
