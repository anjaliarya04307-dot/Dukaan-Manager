import React, { useState } from 'react';
import { CheckCircle2, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useToast } from '../../contexts/ToastContext';
import { BrandLogo } from './BrandLogo';

interface PWAInstallButtonProps {
  compact?: boolean;
  variant?: 'default' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  variant = 'default',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { showToast } = useToast();
  const [showGuide, setShowGuide] = useState(false);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        showToast('Dukaan Manager installed! Open it from your home screen.');
      } else if (outcome === 'dismissed') {
        showToast('Installation cancelled. You can install anytime from Settings.', 'error');
      }
      return;
    }
    setShowGuide(true);
  };

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Dukaan Manager is installed on this device.</span>
        </div>
      );
    }
    return null;
  }

  const buttonLabel = isInstallable ? 'Install App' : compact ? 'Install' : 'Install App';

  return (
    <>
      {variant === 'card' ? (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <BrandLogo size="lg" />
              <div>
                <p className="font-display font-bold text-sm text-[#14151a] dark:text-[#f5f6f8]">
                  Install Dukaan Manager on your phone
                </p>
                <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] mt-0.5 leading-relaxed">
                  {isInstallable
                    ? 'Tap Install App to add Dukaan to your home screen for quick full-screen access.'
                    : isIOS
                      ? 'Add Dukaan to your iPhone or iPad home screen from Safari.'
                      : 'Add Dukaan to your Android home screen via Chrome menu (⋮) → Install app or Add to Home screen.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleInstallClick}
              className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm inline-flex items-center justify-center gap-2 shrink-0"
            >
              {isInstallable ? (
                <Download className="w-4 h-4 shrink-0" />
              ) : (
                <Smartphone className="w-4 h-4 shrink-0" />
              )}
              <span>{isInstallable ? 'Install App' : 'How to Install'}</span>
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0 ${
            isInstallable
              ? 'btn-royal-gold'
              : 'border dm-hairline bg-white dark:bg-[#101218] text-[#14151a] dark:text-[#f2dda0] hover:border-[#d4af37]/50'
          } ${compact ? 'min-h-[40px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm w-full'}`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{buttonLabel}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="dm-card rounded-2xl max-w-sm w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandLogo size="lg" />
                <div>
                  <h3 className="font-display font-bold text-base">
                    {isIOS ? 'Install on iPhone / iPad' : 'Install on Android'}
                  </h3>
                  <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5]">
                    Home screen name: Dukaan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-[#3f4452] dark:text-[#c9cdd4] space-y-2 list-decimal pl-5 leading-relaxed">
                <li>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to place <strong>Dukaan</strong> on your home screen.
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-[#3f4452] dark:text-[#c9cdd4] space-y-2 list-decimal pl-5 leading-relaxed">
                <li>
                  Open this page in <strong>Google Chrome</strong> on your Android phone.
                </li>
                <li>
                  Tap the <strong>three-dot menu (⋮)</strong> in the top-right corner.
                </li>
                <li>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
                <li>
                  Confirm <strong>Install</strong> to launch <strong>Dukaan Manager</strong> in full-screen app mode.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl btn-royal-gold text-sm"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
