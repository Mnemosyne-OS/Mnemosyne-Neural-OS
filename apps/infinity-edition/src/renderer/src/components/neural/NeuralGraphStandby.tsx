// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useI18n } from '../../i18n/useI18n';

interface NeuralGraphStandbyProps {
  /** Callback to trigger graph activation */
  onActivate: () => void;
  /** Whether the activation is in progress */
  isActivating: boolean;
}

/**
 * Renders a sci-fi standby screen for the neural graph, preventing startup lag.
 */
export default function NeuralGraphStandby({ onActivate, isActivating }: NeuralGraphStandbyProps) {
  const { t } = useI18n();

  if (isActivating) {
    return null;
  }

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--bg-void, #141416)',
        padding: '24px',
        zIndex: 10,
      }}
    >
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes pulse {
          0%, 100% { transform: scale(1); opacity: 0.6; }
          50% { transform: scale(1.1); opacity: 1; }
        }
        .neural-launch-btn:hover {
          background: linear-gradient(135deg, rgba(167, 139, 250, 0.35) 0%, rgba(64, 196, 255, 0.35) 100%) !important;
          border-color: rgba(0, 255, 255, 0.8) !important;
          box-shadow: 0 0 35px rgba(0, 255, 255, 0.35) !important;
          transform: translateY(-2px);
        }
        .neural-launch-btn:active {
          transform: translateY(0);
        }
      `}</style>

      <div
        style={{
          background: 'rgba(20, 20, 25, 0.65)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.7), 0 0 40px rgba(167, 139, 250, 0.05)',
          borderRadius: '24px',
          padding: '40px 32px',
          maxWidth: '440px',
          width: '100%',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '24px',
        }}
      >
        <div style={{ position: 'relative', width: '80px', height: '80px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div
            style={{
              position: 'absolute',
              width: '100%',
              height: '100%',
              border: '2px dashed rgba(64, 196, 255, 0.25)',
              borderRadius: '50%',
              animation: 'spin 20s linear infinite',
            }}
          />
          <div
            style={{
              position: 'absolute',
              width: '80%',
              height: '80%',
              border: '1px solid rgba(167, 139, 250, 0.4)',
              borderRadius: '50%',
              boxShadow: '0 0 20px rgba(167, 139, 250, 0.2)',
              animation: 'pulse 3s ease-in-out infinite',
            }}
          />
          <div
            style={{
              width: '24px',
              height: '24px',
              borderRadius: '50%',
              background: 'radial-gradient(circle, #00ffff 0%, rgba(64, 196, 255, 0.8) 60%, rgba(167, 139, 250, 0) 100%)',
              boxShadow: '0 0 30px #40c4ff, 0 0 10px #a78bfa',
              animation: 'pulse 1.5s ease-in-out infinite',
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h3
            style={{
              fontSize: '16px',
              fontWeight: 700,
              fontFamily: 'monospace',
              letterSpacing: '0.15em',
              background: 'linear-gradient(135deg, #ffffff 30%, #a78bfa 70%, #00ffff 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              margin: 0,
            }}
          >
            {t('neural.standbyTitle')}
          </h3>
          <p
            style={{
              fontSize: '11px',
              color: 'rgba(148, 163, 184, 0.85)',
              fontFamily: 'monospace',
              lineHeight: '1.6',
              margin: 0,
              padding: '0 10px',
            }}
          >
            {t('neural.standbyDesc')}
          </p>
        </div>

        <button
          onClick={onActivate}
          className="neural-launch-btn"
          style={{
            background: 'linear-gradient(135deg, rgba(167, 139, 250, 0.15) 0%, rgba(64, 196, 255, 0.15) 100%)',
            border: '1px solid rgba(167, 139, 250, 0.35)',
            borderRadius: '12px',
            color: '#ffffff',
            padding: '12px 28px',
            fontSize: '11px',
            fontWeight: 'bold',
            fontFamily: 'monospace',
            letterSpacing: '0.1em',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: '0 0 25px rgba(167, 139, 250, 0.1)',
            transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        >
          <span style={{ fontSize: '12px', textShadow: '0 0 10px rgba(0, 255, 255, 0.8)' }}>✦</span>
          {t('neural.standbyAction')}
        </button>
      </div>
    </div>
  );
}
