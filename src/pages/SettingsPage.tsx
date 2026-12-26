import React, { useEffect, useState } from 'react';
import { Download, ImagePlus, Loader2, LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import {
  fetchAllShopCollections,
  updateAppSettings,
  updateShopProfile,
} from '../services/shopDataService';
import { compressImageToDataUrl } from '../utils/image';
import { BrandLogo } from '../components/common/BrandLogo';
import { PWAInstallButton } from '../components/common/PWAInstallButton';

export const SettingsPage: React.FC = () => {
  const { shop, appSettings, firebaseUser, logout } = useAuth();
  const { theme, setTheme, planTier, setPlanTier } = useTheme();
  const { showToast } = useToast();

  const [shopName, setShopName] = useState(shop?.shopName || '');
  const [ownerName, setOwnerName] = useState(shop?.ownerName || '');
  const [phone, setPhone] = useState(shop?.phone || '');
  const [address, setAddress] = useState(shop?.address || '');
  const [logoUrl, setLogoUrl] = useState(shop?.logoUrl || '');
  const [gstEnabled, setGstEnabled] = useState(Boolean(shop?.gstEnabled));
  const [gstin, setGstin] = useState(shop?.gstin || '');
  const [defaultGstPercent, setDefaultGstPercent] = useState(shop?.defaultGstPercent || 0);
  const [currencySymbol, setCurrencySymbol] = useState(shop?.currencySymbol || '₹');
  const [billPrefix, setBillPrefix] = useState(shop?.billPrefix || 'DM');

  const [language, setLanguage] = useState<'en' | 'hi' | 'hinglish'>(appSettings?.language || 'hinglish');
  const [voiceName, setVoiceName] = useState(appSettings?.voiceName || '');
  const [voiceRate, setVoiceRate] = useState(appSettings?.voiceRate || 1);
  const [lowStockNotifications, setLowStockNotifications] = useState(appSettings?.lowStockNotifications ?? true);
  const [allowNegativeStock, setAllowNegativeStock] = useState(appSettings?.allowNegativeStock ?? false);
  const [invoiceFooterNote, setInvoiceFooterNote] = useState(appSettings?.invoiceFooterNote || '');

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const handleLogoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 160, 0.78);
      setLogoUrl(dataUrl);
      showToast('Logo ready. Tap Save Settings to apply.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Logo upload failed.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    if (!shopName.trim()) {
      showToast('Shop name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await Promise.all([
        updateShopProfile(shop.id, {
          shopName: shopName.trim().slice(0, 160),
          ownerName: ownerName.trim().slice(0, 120),
          phone: phone.trim().slice(0, 20),
          address: address.trim().slice(0, 400),
          logoUrl,
          gstEnabled,
          gstin: gstin.trim().toUpperCase().slice(0, 24),
          defaultGstPercent: gstEnabled ? Math.min(28, Math.max(0, Number(defaultGstPercent) || 0)) : 0,
          currencySymbol: currencySymbol.trim().slice(0, 8) || '₹',
          billPrefix: billPrefix.trim().toUpperCase().slice(0, 12) || 'DM',
        }),
        updateAppSettings(shop.id, {
          theme,
          language,
          voiceName,
          voiceRate: Math.min(2, Math.max(0.5, Number(voiceRate) || 1)),
          lowStockNotifications,
          allowNegativeStock,
          invoiceFooterNote: invoiceFooterNote.trim().slice(0, 240),
        }),
      ]);
      showToast('Settings saved successfully.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleBackup = async () => {
    if (!shop || !firebaseUser) return;
    setExporting(true);
    try {
      const data = await fetchAllShopCollections(shop.id, firebaseUser.uid);
      const backup = {
        exportedAt: new Date().toISOString(),
        shop,
        appSettings,
        ...data,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dukaan-manager-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Full shop backup exported.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Backup export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      {/* Shop Identity & Editable Logo */}
      <section className="dm-card rounded-2xl p-5 space-y-4">
        <h2 className="font-display font-bold text-base">Shop profile & logo</h2>

        <div className="flex items-center gap-4">
          <BrandLogo src={logoUrl} alt="Shop logo" size="xl" />
          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <ImagePlus className="w-4 h-4" />
              <input type="file" accept="image/*" onChange={handleLogoPick} className="sr-only" />
              <span>{logoUrl ? 'Change shop logo' : 'Upload shop logo'}</span>
            </label>
            {logoUrl && (
              <button
                type="button"
                onClick={() => setLogoUrl('')}
                className="text-xs font-medium text-red-700 dark:text-red-400 hover:underline px-2"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Shop name *</label>
            <input type="text" required value={shopName} onChange={(e) => setShopName(e.target.value)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Owner name</label>
            <input type="text" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Shop phone</label>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Currency symbol</label>
            <input type="text" value={currencySymbol} onChange={(e) => setCurrencySymbol(e.target.value)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">Shop address</label>
          <textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
        </div>
      </section>

      {/* Invoice & GST */}
      <section className="dm-card rounded-2xl p-5 space-y-4">
        <h2 className="font-display font-bold text-base">Invoice & GST settings</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Bill number prefix</label>
            <input type="text" value={billPrefix} onChange={(e) => setBillPrefix(e.target.value.toUpperCase())} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Invoice footer message</label>
            <input type="text" value={invoiceFooterNote} onChange={(e) => setInvoiceFooterNote(e.target.value)} placeholder="Thank you for shopping!" className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="text-sm font-medium">Enable GST on invoices (optional)</span>
          <input type="checkbox" checked={gstEnabled} onChange={(e) => setGstEnabled(e.target.checked)} className="w-5 h-5 accent-[#9a7412] dark:accent-[#d4af37]" />
        </label>

        {gstEnabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">GSTIN</label>
              <input type="text" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Default GST %</label>
              <input type="number" min={0} max={28} value={defaultGstPercent} onChange={(e) => setDefaultGstPercent(Number(e.target.value))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
            </div>
          </div>
        )}
      </section>

      {/* Appearance, Language, Voice & Alerts */}
      <section className="dm-card rounded-2xl p-5 space-y-4">
        <h2 className="font-display font-bold text-base">Theme, language & voice assistant</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value === 'dark' ? 'dark' : 'light')}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161922] text-sm"
            >
              <option value="dark">Midnight Black (Default)</option>
              <option value="light">Warm Ivory Light</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Assistant language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'en' | 'hi' | 'hinglish')}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161922] text-sm"
            >
              <option value="hinglish">Hinglish (Natural Indian)</option>
              <option value="hi">Hindi (हिन्दी)</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>

        {/* Standard vs Premium Visual Tier Preview */}
        <div className={`rounded-xl p-4 space-y-2.5 ${planTier === 'premium' ? 'dm-card-premium' : 'border border-slate-200 dark:border-white/10 bg-[#faf8f4] dark:bg-[#141720]'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[#14151a] dark:text-white">
                Edition visual style
              </p>
              <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] mt-0.5">
                Visual preview only — does not change subscription pricing, billing, or access permissions.
              </p>
            </div>
            <div className="inline-flex rounded-lg dm-card p-0.5 shrink-0" role="group" aria-label="Appearance tier preview">
              <button
                type="button"
                onClick={() => setPlanTier('standard')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                  planTier === 'standard'
                    ? 'bg-[#14151a] text-white dark:bg-white/12 dark:text-white'
                    : 'text-[#5a5e6b] dark:text-[#a6aab5] hover:text-[#14151a] dark:hover:text-white'
                }`}
              >
                Standard
              </button>
              <button
                type="button"
                onClick={() => setPlanTier('premium')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                  planTier === 'premium'
                    ? 'btn-royal-gold'
                    : 'text-[#5a5e6b] dark:text-[#a6aab5] hover:text-[#14151a] dark:hover:text-white'
                }`}
              >
                Premium
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Fallback browser voice (female preference)</label>
            <select
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161922] text-sm"
            >
              <option value="">Auto (Studio Female Voice / Best Hindi-English Female)</option>
              {voices.map((v) => (
                <option key={`${v.name}-${v.lang}`} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Speech speed ({voiceRate.toFixed(1)}x)</label>
            <input
              type="range"
              min="0.7"
              max="1.4"
              step="0.1"
              value={voiceRate}
              onChange={(e) => setVoiceRate(Number(e.target.value))}
              className="w-full mt-3 accent-[#9a7412] dark:accent-[#d4af37]"
            />
          </div>
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm">Show low-stock notifications</span>
            <input type="checkbox" checked={lowStockNotifications} onChange={(e) => setLowStockNotifications(e.target.checked)} className="w-5 h-5 accent-[#9a7412] dark:accent-[#d4af37]" />
          </label>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm">Allow negative stock without blocking</span>
            <input type="checkbox" checked={allowNegativeStock} onChange={(e) => setAllowNegativeStock(e.target.checked)} className="w-5 h-5 accent-[#9a7412] dark:accent-[#d4af37]" />
          </label>
        </div>
      </section>

      {/* Android App Installation */}
      <section className="dm-card rounded-2xl p-5">
        <PWAInstallButton variant="card" />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="submit"
          disabled={saving}
          className="min-h-[48px] px-6 rounded-xl btn-royal-gold text-sm flex items-center gap-2 disabled:opacity-60"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          Save Settings
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={handleBackup}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Exporting...' : 'Backup JSON'}
          </button>
          <button
            type="button"
            onClick={logout}
            className="min-h-[44px] px-4 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4" /> Logout
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Signed in as <span className="font-mono-num">{firebaseUser?.email}</span>
      </p>
    </form>
  );
};
