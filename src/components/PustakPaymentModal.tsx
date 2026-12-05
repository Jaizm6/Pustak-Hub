import React, { useState } from 'react';
import {
  X,
  Crown,
  Smartphone,
  CreditCard,
  KeyRound,
  Settings2,
  Check,
  Copy,
  ExternalLink,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { useSubscription, sanitizeCheckoutUrl } from '../hooks/useSubscription';
import { OwnerGatewayConfig } from '../types/sync';
import { M3ShapeBadge } from './M3Shapes';

interface PustakPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  showToast: (msg: string) => void;
}

type PaymentTab = 'upi' | 'card' | 'license' | 'owner';

export const PustakPaymentModal: React.FC<PustakPaymentModalProps> = ({
  isOpen,
  onClose,
  showToast,
}) => {
  const {
    meta,
    tier,
    planLabel,
    daysRemaining,
    trialAlreadyUsed,
    activateTrial,
    verifyUtrPayment,
    activateCardPayment,
    activateLicenseKey,
    updateOwnerGatewayConfig,
    generateLicenseKey,
  } = useSubscription();

  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'yearly'>('yearly');
  const [activeTab, setActiveTab] = useState<PaymentTab>('upi');
  const [utrInput, setUtrInput] = useState('');
  const [cardRefInput, setCardRefInput] = useState('');
  const [licenseInput, setLicenseInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Owner Gateway Setup state
  const [ownerForm, setOwnerForm] = useState<OwnerGatewayConfig>(meta.ownerGatewayConfig);
  const [generatedKey, setGeneratedKey] = useState<string>('');
  const [keyGenPlan, setKeyGenPlan] = useState<'monthly' | 'yearly'>('yearly');

  if (!isOpen) return null;

  const amountInr = selectedPlan === 'yearly' ? 499 : 99;
  const merchantUpi = ownerForm.merchantUpiId || 'pustakhub@upi';
  const merchantName = ownerForm.merchantName || 'Pustak Hub Pro';
  const upiDeepLink = `upi://pay?pa=${encodeURIComponent(merchantUpi)}&pn=${encodeURIComponent(
    merchantName
  )}&am=${amountInr}&cu=INR&tn=${encodeURIComponent(`PustakHub Pro ${selectedPlan}`)}`;

  const checkoutLinks = [
    {
      label: 'Razorpay Checkout',
      url: sanitizeCheckoutUrl(
        selectedPlan === 'yearly' ? ownerForm.razorpayYearlyUrl : ownerForm.razorpayMonthlyUrl
      ),
    },
    {
      label: 'Stripe Checkout',
      url: sanitizeCheckoutUrl(ownerForm.stripeUrl),
    },
    {
      label: 'LemonSqueezy Checkout',
      url: sanitizeCheckoutUrl(ownerForm.lemonSqueezyUrl),
    },
  ].filter((item) => item.url !== null);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied`);
    } catch {
      showToast('Copy unavailable in this browser');
    }
  };

  const handleUtrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = verifyUtrPayment(selectedPlan, utrInput);
    if (!res.ok) {
      setErrorMsg(res.error || 'UTR verification failed.');
      return;
    }
    showToast(`Pustak Pro (${selectedPlan === 'yearly' ? '₹499/yr' : '₹99/mo'}) unlocked!`);
    onClose();
  };

  const handleCardVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = activateCardPayment(selectedPlan, cardRefInput);
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not verify payment reference.');
      return;
    }
    showToast('Pustak Pro card subscription activated!');
    onClose();
  };

  const handleLicenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = activateLicenseKey(licenseInput);
    if (!res.ok) {
      setErrorMsg(res.error || 'Invalid license key.');
      return;
    }
    showToast('License key verified! Pustak Pro activated.');
    onClose();
  };

  const handleSaveOwnerConfig = (e: React.FormEvent) => {
    e.preventDefault();
    updateOwnerGatewayConfig(ownerForm);
    showToast('Owner payment gateway configuration saved');
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] w-full max-w-lg max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-xs">
        {/* Header */}
        <div className="px-4 py-3.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <M3ShapeBadge shape="clover4" className="w-9 h-9 shrink-0">
              <Crown className="w-4 h-4 text-[var(--amber)]" />
            </M3ShapeBadge>
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-[var(--text)] truncate">
                Pustak Cloud Plans & Pay
              </h3>
              <p className="text-[10px] text-[var(--text3)] truncate">
                Current: <strong className="text-[var(--amber)]">{planLabel}</strong>
                {tier !== 'free' && ` · ${daysRemaining}d remaining`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="m3-press p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--text2)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
          {/* Explicit 14-Day Free Trial Banner (Opt-in Only) */}
          {tier === 'free' && !trialAlreadyUsed && (
            <div className="p-3 rounded-[20px] bg-[var(--amber)]/10 border border-[var(--amber)]/30 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-xs text-[var(--amber)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>14-Day Free Pro Trial</span>
                </div>
                <p className="text-[10px] text-[var(--text2)] mt-0.5">
                  Opt-in only. Try unlimited cloud sync & encrypted snapshots free for 14 days.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  activateTrial();
                  showToast('14-Day Free Pro Trial activated!');
                }}
                className="m3-press shrink-0 h-8 px-3 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold text-[11px] cursor-pointer"
              >
                Activate Trial
              </button>
            </div>
          )}

          {/* Plan Selector: Monthly vs Yearly */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedPlan('monthly')}
              className={`m3-press p-3 rounded-[20px] border text-left cursor-pointer transition-all ${
                selectedPlan === 'monthly'
                  ? 'bg-[var(--amber)]/15 border-[var(--amber)] shadow-xs'
                  : 'bg-[var(--surface2)] border-[var(--border)] hover:bg-[var(--surface3)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-[var(--text)]">Monthly Pro</span>
                {selectedPlan === 'monthly' && <Check className="w-4 h-4 text-[var(--amber)]" />}
              </div>
              <div className="mt-1 font-serif-title text-lg font-extrabold text-[var(--amber)]">
                ₹99 <span className="text-[10px] font-sans font-normal text-[var(--text3)]">/ month</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedPlan('yearly')}
              className={`m3-press p-3 rounded-[20px] border text-left cursor-pointer transition-all relative ${
                selectedPlan === 'yearly'
                  ? 'bg-[var(--amber)]/15 border-[var(--amber)] shadow-xs'
                  : 'bg-[var(--surface2)] border-[var(--border)] hover:bg-[var(--surface3)]'
              }`}
            >
              <span className="absolute -top-2 right-3 px-2 py-0.5 rounded-full bg-emerald-500 text-white text-[9px] font-extrabold">
                SAVE 58%
              </span>
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-[var(--text)]">Yearly Pro</span>
                {selectedPlan === 'yearly' && <Check className="w-4 h-4 text-[var(--amber)]" />}
              </div>
              <div className="mt-1 font-serif-title text-lg font-extrabold text-[var(--amber)]">
                ₹499 <span className="text-[10px] font-sans font-normal text-[var(--text3)]">/ year</span>
              </div>
            </button>
          </div>

          {/* 4 Payment Method Tabs */}
          <div className="grid grid-cols-4 gap-1 bg-[var(--surface2)] p-1 rounded-2xl border border-[var(--border)]">
            {[
              { id: 'upi' as PaymentTab, label: 'UPI Pay', icon: Smartphone },
              { id: 'card' as PaymentTab, label: 'Card / Link', icon: CreditCard },
              { id: 'license' as PaymentTab, label: 'License Key', icon: KeyRound },
              { id: 'owner' as PaymentTab, label: 'Owner Setup', icon: Settings2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setErrorMsg(null);
                  }}
                  className={`m3-press py-2 px-1.5 rounded-xl text-[10px] sm:text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    active
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-[11px]">
              {errorMsg}
            </div>
          )}

          {/* TAB 1: UPI INSTANT PAY */}
          {activeTab === 'upi' && (
            <form onSubmit={handleUtrSubmit} className="space-y-3 bg-[var(--surface2)] border border-[var(--border)] rounded-[22px] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-xs text-[var(--text)]">Pay ₹{amountInr} via UPI App</div>
                  <div className="text-[10px] text-[var(--text3)]">
                    GPay, PhonePe, Paytm, BHIM · Instant UTR unlock
                  </div>
                </div>
                <a
                  href={upiDeepLink}
                  className="m3-press h-8 px-3 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 shrink-0"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Open UPI</span>
                </a>
              </div>

              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                <div className="min-w-0">
                  <div className="text-[9px] uppercase tracking-wider text-[var(--text3)] font-bold">
                    Merchant UPI ID
                  </div>
                  <div className="font-mono text-xs text-[var(--text)] truncate">{merchantUpi}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(merchantUpi, 'UPI ID')}
                  className="m3-press px-2.5 py-1 rounded-lg bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] text-[10px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-[var(--text2)]">
                  Enter 12-Digit UPI UTR / Transaction Reference
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  placeholder="e.g. 429812345678"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] font-mono outline-none"
                />
              </div>

              <button
                type="submit"
                className="m3-press w-full py-2.5 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs cursor-pointer"
              >
                Verify 12-Digit UTR & Unlock Pro
              </button>
            </form>
          )}

          {/* TAB 2: CARD / CHECKOUT GATEWAY */}
          {activeTab === 'card' && (
            <form onSubmit={handleCardVerify} className="space-y-3 bg-[var(--surface2)] border border-[var(--border)] rounded-[22px] p-3.5">
              <div className="font-bold text-xs text-[var(--text)]">
                Card / International Checkout Gateways
              </div>

              {checkoutLinks.length > 0 ? (
                <div className="space-y-2">
                  {checkoutLinks.map((gw) => (
                    <a
                      key={gw.label}
                      href={gw.url!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="m3-press w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] flex items-center justify-between text-xs font-semibold text-[var(--text)]"
                    >
                      <span>{gw.label} · ₹{amountInr}</span>
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--amber)]" />
                    </a>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text3)]">
                  No gateway checkout URLs configured yet. Add HTTPS Razorpay, Stripe, or LemonSqueezy links in the{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('owner')}
                    className="text-[var(--amber)] underline cursor-pointer"
                  >
                    Owner Setup
                  </button>{' '}
                  tab.
                </div>
              )}

              <div className="space-y-1.5 pt-1">
                <label className="block text-[11px] font-semibold text-[var(--text2)]">
                  Gateway Payment / Order ID
                </label>
                <input
                  type="text"
                  value={cardRefInput}
                  onChange={(e) => setCardRefInput(e.target.value)}
                  placeholder="pay_... or cs_live_..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] font-mono outline-none"
                />
              </div>

              <button
                type="submit"
                className="m3-press w-full py-2.5 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs cursor-pointer"
              >
                Confirm Gateway Receipt
              </button>
            </form>
          )}

          {/* TAB 3: LICENSE KEY ACTIVATION */}
          {activeTab === 'license' && (
            <form onSubmit={handleLicenseSubmit} className="space-y-3 bg-[var(--surface2)] border border-[var(--border)] rounded-[22px] p-3.5">
              <div>
                <div className="font-bold text-xs text-[var(--text)]">Activate Pro License Key</div>
                <p className="text-[10px] text-[var(--text3)] mt-0.5">
                  Accepts <code className="text-[var(--amber)]">PUSTAK-YR-XXXX-XXXX</code> or{' '}
                  <code className="text-[var(--amber)]">PUSTAK-MO-XXXX-XXXX</code>
                </p>
              </div>

              <input
                type="text"
                value={licenseInput}
                onChange={(e) => setLicenseInput(e.target.value.toUpperCase())}
                placeholder="PUSTAK-YR-XXXX-XXXX"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] font-mono tracking-wider outline-none uppercase"
              />

              <button
                type="submit"
                className="m3-press w-full py-2.5 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs cursor-pointer"
              >
                Activate License Key
              </button>
            </form>
          )}

          {/* TAB 4: OWNER GATEWAY SETUP & LICENSE KEY GENERATOR */}
          {activeTab === 'owner' && (
            <div className="space-y-3 bg-[var(--surface2)] border border-[var(--border)] rounded-[22px] p-3.5">
              <form onSubmit={handleSaveOwnerConfig} className="space-y-2.5">
                <div className="font-bold text-xs text-[var(--amber)] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Owner Gateway Setup</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-[var(--text3)] mb-1">Merchant UPI ID</label>
                    <input
                      type="text"
                      value={ownerForm.merchantUpiId}
                      onChange={(e) => setOwnerForm({ ...ownerForm, merchantUpiId: e.target.value })}
                      placeholder="yourname@okaxis"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text3)] mb-1">Merchant Display Name</label>
                    <input
                      type="text"
                      value={ownerForm.merchantName}
                      onChange={(e) => setOwnerForm({ ...ownerForm, merchantName: e.target.value })}
                      placeholder="Pustak Hub Pro"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text3)] mb-1">Razorpay Monthly URL (HTTPS)</label>
                    <input
                      type="url"
                      value={ownerForm.razorpayMonthlyUrl}
                      onChange={(e) => setOwnerForm({ ...ownerForm, razorpayMonthlyUrl: e.target.value })}
                      placeholder="https://rzp.io/..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text3)] mb-1">Razorpay Yearly URL (HTTPS)</label>
                    <input
                      type="url"
                      value={ownerForm.razorpayYearlyUrl}
                      onChange={(e) => setOwnerForm({ ...ownerForm, razorpayYearlyUrl: e.target.value })}
                      placeholder="https://rzp.io/..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text3)] mb-1">Stripe Payment Link</label>
                    <input
                      type="url"
                      value={ownerForm.stripeUrl}
                      onChange={(e) => setOwnerForm({ ...ownerForm, stripeUrl: e.target.value })}
                      placeholder="https://buy.stripe.com/..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[var(--text3)] mb-1">LemonSqueezy Checkout Link</label>
                    <input
                      type="url"
                      value={ownerForm.lemonSqueezyUrl}
                      onChange={(e) => setOwnerForm({ ...ownerForm, lemonSqueezyUrl: e.target.value })}
                      placeholder="https://...lemonsqueezy.com/..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="m3-press w-full py-2 rounded-xl bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-bold text-xs cursor-pointer"
                >
                  Save Gateway Configuration
                </button>
              </form>

              <div className="pt-2.5 border-t border-[var(--border)] space-y-2">
                <div className="font-bold text-xs text-[var(--text)]">Generate Customer License Key</div>
                <div className="flex items-center gap-2">
                  <select
                    value={keyGenPlan}
                    onChange={(e) => setKeyGenPlan(e.target.value as 'monthly' | 'yearly')}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] outline-none"
                  >
                    <option value="yearly">Yearly (PUSTAK-YR)</option>
                    <option value="monthly">Monthly (PUSTAK-MO)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setGeneratedKey(generateLicenseKey(keyGenPlan))}
                    className="m3-press px-3 py-1.5 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs cursor-pointer"
                  >
                    Generate Key
                  </button>
                </div>
                {generatedKey && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--amber)]/40">
                    <code className="font-mono text-xs font-bold text-[var(--amber)]">{generatedKey}</code>
                    <button
                      type="button"
                      onClick={() => handleCopy(generatedKey, 'License key')}
                      className="m3-press px-2 py-1 rounded-lg bg-[var(--surface2)] text-[var(--text)] text-[10px] font-semibold cursor-pointer"
                    >
                      Copy
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
