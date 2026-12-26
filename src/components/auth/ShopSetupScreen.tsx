import React, { useState } from 'react';
import { Loader2, LogOut } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from '../common/BrandLogo';

export const ShopSetupScreen: React.FC = () => {
  const { userProfile, createShop, logout } = useAuth();
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState(userProfile?.ownerName || '');
  const [phone, setPhone] = useState(userProfile?.phone || '');
  const [address, setAddress] = useState('');
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstin, setGstin] = useState('');
  const [defaultGstPercent, setDefaultGstPercent] = useState(18);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!shopName.trim()) {
      setError('Please enter your shop name.');
      return;
    }
    if (!ownerName.trim()) {
      setError('Please enter the owner name.');
      return;
    }
    if (!/^[0-9]{10}$/.test(phone.trim())) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      await createShop({
        shopName,
        ownerName,
        phone,
        address,
        gstEnabled,
        gstin,
        defaultGstPercent,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create shop.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f5f0] dark:bg-[#08090c] pt-safe pb-safe flex items-center justify-center p-4">
      <div className="max-w-lg w-full dm-card rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="lg" />
            <div className="min-w-0">
              <h1 className="font-display font-bold text-lg truncate">Setup Your Shop</h1>
              <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5]">Dukaan Manager · Powered by BETU AI</p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="min-h-[40px] px-3 rounded-xl border dm-hairline text-xs font-medium text-[#5a5e6b] dark:text-[#c9cdd4] hover:text-red-500 flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
              Shop name *
            </label>
            <input
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="e.g. Sharma Kirana & General Store"
              className="w-full min-h-[44px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
                Owner name *
              </label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
                Shop phone *
              </label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                placeholder="9876543210"
                className="w-full min-h-[44px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#3f4452] dark:text-[#c9cdd4] mb-1">
              Shop address
            </label>
            <textarea
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop No, Market, City, Pincode"
              className="w-full px-3.5 py-2.5 rounded-xl border dm-hairline bg-white dark:bg-[#161922] text-sm focus:outline-none focus:ring-2 focus:ring-[#d4af37]/60"
            />
          </div>

          <div className="p-4 rounded-xl bg-black/[0.02] dark:bg-[#161922] border dm-hairline space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-sm font-medium text-[#14151a] dark:text-[#f5f6f8]">
                Enable GST on bills (optional)
              </span>
              <input
                type="checkbox"
                checked={gstEnabled}
                onChange={(e) => setGstEnabled(e.target.checked)}
                className="w-5 h-5 accent-[#d4af37]"
              />
            </label>

            {gstEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-[#5a5e6b] dark:text-[#a6aab5] mb-1">
                    GSTIN (optional)
                  </label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="22AAAAA0000A1Z5"
                    className="w-full min-h-[40px] px-3 rounded-lg border dm-hairline bg-white dark:bg-[#101218] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5a5e6b] dark:text-[#a6aab5] mb-1">
                    Default GST %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    value={defaultGstPercent}
                    onChange={(e) => setDefaultGstPercent(Number(e.target.value))}
                    className="w-full min-h-[40px] px-3 rounded-lg border dm-hairline bg-white dark:bg-[#101218] text-sm font-mono-num"
                  />
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-xl btn-royal-gold disabled:opacity-60 text-sm flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Start Using Dukaan Manager
          </button>
        </form>
      </div>
    </div>
  );
};
