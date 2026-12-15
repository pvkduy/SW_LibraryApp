import { Component } from 'react'

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    }
  }

  componentDidCatch(error, errorInfo) {
    console.error('ShelfHelp ErrorBoundary caught an error:', error, errorInfo)
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' })
  }

  handleReload = () => {
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="auth-viewport" style={{ alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <section className="sh-card" role="alert" style={{ maxWidth: '480px', textAlign: 'center' }}>
            <h1 style={{ color: '#241e19', marginTop: 0 }}>Something went wrong</h1>
            <p style={{ color: '#6e665e', lineHeight: 1.5 }}>
              ShelfHelp encountered an unexpected problem while displaying this view.
            </p>
            {this.state.errorMessage && (
              <p style={{ fontSize: '12px', color: 'var(--error-red-hover)', background: 'var(--error-red-bg-strong)', border: '1px solid var(--error-red-soft-border)', padding: '8px 12px', borderRadius: '8px' }}>
                {this.state.errorMessage}
              </p>
            )}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '16px' }}>
              <button type="button" className="auth-btn-secondary" onClick={this.handleReset}>
                Try Again
              </button>
              <button type="button" className="auth-btn-primary" onClick={this.handleReload}>
                Reload Page
              </button>
            </div>
          </section>
        </div>
      )
    }

    return this.props.children
  }
}
