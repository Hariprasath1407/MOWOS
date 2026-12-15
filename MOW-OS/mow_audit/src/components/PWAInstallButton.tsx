import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className="flex items-center gap-1.5 rounded-lg border border-[#FACC15]/40 bg-[#FACC15]/10 px-3 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-[#FACC15]/20 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#1C1C1C] px-3 py-1.5 text-xs font-medium text-white hover:border-[#FACC15] whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-3.5 w-3.5 text-[#FACC15]" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#1C1C1C] border border-white/10 p-6">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-white">Install MOW OS on iOS</h3>
                <button onClick={() => setShowIOSGuide(false)} className="text-[#A3A3A3] hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-[#A3A3A3]">
                <li>1. Tap the <strong className="text-white">Share</strong> icon in Safari.</li>
                <li>2. Scroll down and select <strong className="text-white">Add to Home Screen</strong>.</li>
              </ol>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#FACC15] py-2.5 text-sm font-bold text-[#111111]"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
