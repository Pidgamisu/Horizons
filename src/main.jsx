import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { AURORA_KEYFRAMES } from './ui/AuroraBackground.jsx'

// Global styles
const style = document.createElement('style')
style.textContent = `
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes targetPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.3; }
  }
  @keyframes zonePulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.5; }
  }
  /* The hover zoom (CardTooltip) growing out of the card it belongs to. */
  @keyframes horizons-card-zoom {
    from { opacity: 0; transform: scale(0.86); }
    to   { opacity: 1; transform: scale(1); }
  }
  * { box-sizing: border-box; }
  ::-webkit-scrollbar { width: 4px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 2px; }
`
style.textContent += AURORA_KEYFRAMES
document.head.appendChild(style)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
