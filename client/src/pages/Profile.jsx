import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Mail, Building2, MapPin, Lock, Eye, EyeOff, Save,
  CheckCircle2, Sliders, Phone, RotateCcw
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import api, { parseApiError, getUserAvatarUrl } from '../lib/api';
import { validateIndianMobile } from '../lib/invoiceUtils';
import { revokeObjectUrlSafe } from '../lib/imageUploadUtils';
import ImageUploader from '../components/common/ImageUploader';

const ROLE_LABELS = {
  COMPANY_ADMIN: 'Company Admin',
  ADMIN: 'Company Admin',
  MANAGER: 'Manager',
  WORKER: 'Worker',
};

const WORK_PERMISSIONS = {
  COMPANY_ADMIN: [
    'Company settings, branding, tax & bank settlement configuration',
    'Team onboarding, role & warehouse permission administration',
    'Approve transfers, physical stock counts & removals',
    'View Inventory Valuation, Stock Aging & Immutable Ledger',
  ],
  MANAGER: [
    'View team roster & submit removal requests',
    'Approve inter-warehouse transfers & stock count variances',
    'Create & validate purchases, receipts, deliveries & invoices',
    'View Inventory Valuation, Stock Aging & Ledger (within warehouse scope)',
  ],
  WORKER: [
    'View inventory balances & catalog items in assigned warehouses',
    'Create & process receipts, deliveries, transfers & returns',
    'Submit physical stock counts',
  ],
};

function computePasswordStrength(pw) {
  if (!pw) return { label: '', pct: 0, color: 'bg-espresso-200' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { label: 'Weak', pct: 25, color: 'bg-red-500' };
  if (score === 2) return { label: 'Fair', pct: 55, color: 'bg-amber-500' };
  if (score === 3) return { label: 'Good', pct: 80, color: 'bg-emerald-500' };
  return { label: 'Strong', pct: 100, color: 'bg-emerald-600' };
}

const Profile = () => {
  const { user, company, membership, role, refreshUser } = useAuth();
  const effectiveRole = role || user?.role || 'WORKER';
  const roleLabel = ROLE_LABELS[effectiveRole] || effectiveRole;

  const resolvedDefaultWh =
    membership?.preferences?.defaultWarehouseId ??
    user?.personalPreferences?.defaultWarehouseId ??
    '';

  const [name, setName] = useState(user?.name || '');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [dateFormat, setDateFormat] = useState(user?.personalPreferences?.dateFormat || 'DD/MM/YYYY');
  const [timezone, setTimezone] = useState(user?.personalPreferences?.timezone || 'Asia/Kolkata');
  const [defaultWarehouseId, setDefaultWarehouseId] = useState(resolvedDefaultWh);
  const [emailAlerts, setEmailAlerts] = useState(user?.personalPreferences?.emailAlerts !== false);

  const [warehouses, setWarehouses] = useState([]);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [stagedAvatar, setStagedAvatar] = useState({
    file: null,
    previewUrl: '',
    remove: false,
    progress: 0,
    error: '',
  });
  const stagedAvatarRef = useRef(stagedAvatar);
  const [profileSaving, setProfileSaving] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [profileErrors, setProfileErrors] = useState({});

  useEffect(() => {
    stagedAvatarRef.current = stagedAvatar;
  }, [stagedAvatar]);

  useEffect(() => () => {
    revokeObjectUrlSafe(stagedAvatarRef.current?.previewUrl);
  }, []);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  useEffect(() => {
    setName(user?.name || '');
    setDisplayName(user?.displayName || '');
    setPhone(user?.phone || '');
    setDateFormat(user?.personalPreferences?.dateFormat || 'DD/MM/YYYY');
    setTimezone(user?.personalPreferences?.timezone || 'Asia/Kolkata');
    setDefaultWarehouseId(
      membership?.preferences?.defaultWarehouseId ??
        user?.personalPreferences?.defaultWarehouseId ??
        ''
    );
    setEmailAlerts(user?.personalPreferences?.emailAlerts !== false);
  }, [user, membership, company?._id]);

  useEffect(() => {
    api
      .get('/warehouses?activeOnly=true')
      .then((res) => setWarehouses(Array.isArray(res.data) ? res.data : res.data?.warehouses || []))
      .catch(() => setWarehouses([]));
  }, [company?._id]);

  const strength = useMemo(() => computePasswordStrength(newPassword), [newPassword]);
  const requiresCurrentPassword = user?.hasPassword !== false && !user?.googleLinked
    ? true
    : Boolean(user?.hasPassword);

  const hasStagedAvatarChange = Boolean(stagedAvatar.file || stagedAvatar.remove);
  const isPersonalDirty =
    hasStagedAvatarChange ||
    name !== (user?.name || '') ||
    displayName !== (user?.displayName || '') ||
    phone !== (user?.phone || '');

  const commitStagedAvatar = async () => {
    if (!stagedAvatar.file && !stagedAvatar.remove) return false;
    try {
      setAvatarUploading(true);
      setStagedAvatar((prev) => ({ ...prev, error: '', progress: prev.file ? 10 : 0 }));

      if (stagedAvatar.file) {
        const fd = new FormData();
        fd.append('avatar', stagedAvatar.file);
        await api.post('/auth/profile/avatar', fd, {
          onUploadProgress: (evt) => {
            if (!evt.total) return;
            const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
            setStagedAvatar((prev) => ({ ...prev, progress: pct }));
          },
        });
      } else if (stagedAvatar.remove) {
        await api.delete('/auth/profile/avatar');
      }

      revokeObjectUrlSafe(stagedAvatar.previewUrl);
      setStagedAvatar({ file: null, previewUrl: '', remove: false, progress: 0, error: '' });
      return true;
    } catch (err) {
      const msg = parseApiError(err, { fallback: 'Image upload failed. Please try again.' }).message;
      setStagedAvatar((prev) => ({ ...prev, error: msg, progress: 0 }));
      throw new Error(msg);
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleSavePersonal = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!name.trim() || name.trim().length < 2) {
      errs.name = 'Full name must be at least 2 characters.';
    }
    if (phone.trim()) {
      const check = validateIndianMobile(phone);
      if (!check.valid) errs.phone = check.error;
    }
    setProfileErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      setProfileSaving(true);
      if (hasStagedAvatarChange) {
        await commitStagedAvatar();
      }
      await api.put('/auth/profile', {
        name: name.trim(),
        displayName: displayName.trim(),
        phone: phone.trim(),
      });
      await refreshUser();
      toast.success('Personal profile saved.');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not save personal profile.' });
      if (parsed.fieldErrors) setProfileErrors(parsed.fieldErrors);
      toast.error(err.message || parsed.message);
    } finally {
      setProfileSaving(false);
    }
  };

  const handleCancelPersonal = () => {
    revokeObjectUrlSafe(stagedAvatar.previewUrl);
    setStagedAvatar({ file: null, previewUrl: '', remove: false, progress: 0, error: '' });
    setName(user?.name || '');
    setDisplayName(user?.displayName || '');
    setPhone(user?.phone || '');
    setProfileErrors({});
    toast.success('Reverted unsaved profile changes.');
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    try {
      setPrefsSaving(true);
      await api.put('/auth/profile', {
        personalPreferences: {
          dateFormat,
          timezone,
          defaultWarehouseId: defaultWarehouseId || null,
          emailAlerts: Boolean(emailAlerts),
        },
      });
      await refreshUser();
      toast.success('Personal preferences saved.');
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Could not save preferences.' }).message);
    } finally {
      setPrefsSaving(false);
    }
  };

  const handleAvatarSelect = ({ file, previewUrl }) => {
    revokeObjectUrlSafe(stagedAvatar.previewUrl);
    setStagedAvatar({ file, previewUrl, remove: false, progress: 0, error: '' });
  };

  const handleAvatarStageRemove = () => {
    revokeObjectUrlSafe(stagedAvatar.previewUrl);
    if (!getUserAvatarUrl(user)) {
      setStagedAvatar({ file: null, previewUrl: '', remove: false, progress: 0, error: '' });
      return;
    }
    setStagedAvatar({ file: null, previewUrl: '', remove: true, progress: 0, error: '' });
  };

  const handleAvatarCancel = () => {
    revokeObjectUrlSafe(stagedAvatar.previewUrl);
    setStagedAvatar({ file: null, previewUrl: '', remove: false, progress: 0, error: '' });
  };

  const handleAvatarSaveOnly = async () => {
    const wasRemoval = Boolean(stagedAvatar.remove);
    try {
      const didChange = await commitStagedAvatar();
      if (didChange) {
        await refreshUser();
        toast.success(wasRemoval ? 'Profile picture removed.' : 'Profile picture saved.');
      }
    } catch (err) {
      toast.error(err.message || 'Image upload failed. Please try again.');
    }
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    setPasswordError('');
    if (requiresCurrentPassword && !currentPassword) {
      setPasswordError('Current password is required.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    try {
      setPasswordSaving(true);
      const res = await api.put('/auth/password', {
        currentPassword: requiresCurrentPassword ? currentPassword : '',
        newPassword,
      });
      if (res.data?.token) {
        localStorage.setItem('token', res.data.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await refreshUser();
      toast.success('Password updated successfully.');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not update password.' });
      setPasswordError(parsed.message);
      toast.error(parsed.message);
    } finally {
      setPasswordSaving(false);
    }
  };

  const savedAvatarUrl = getUserAvatarUrl(user);
  const avatarSrc = stagedAvatar.remove
    ? ''
    : stagedAvatar.previewUrl || savedAvatarUrl;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-16">
      {/* Header */}
      <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream rounded-3xl p-6 sm:p-8 shadow-editorial-lg border border-white/10">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
          <div className="h-20 w-20 rounded-full bg-brand-500/20 border-2 border-brand-300/40 flex items-center justify-center text-2xl font-extrabold text-cream overflow-hidden shrink-0">
            {avatarSrc ? (
              <img src={avatarSrc} alt={user?.name} className="h-full w-full object-cover" />
            ) : (
              <span>{(user?.displayName || user?.name)?.charAt(0)?.toUpperCase() || 'U'}</span>
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight truncate">
                {user?.displayName || user?.name}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase bg-brand-500 text-cream">
                {roleLabel}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                {membership?.status || 'ACTIVE'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-cream/75 flex items-center gap-2">
              <Mail size={14} /> {user?.email}
            </p>
            <div className="flex flex-wrap gap-4 text-xs text-cream/65 pt-1">
              {company && (
                <span className="inline-flex items-center gap-1.5">
                  <Building2 size={13} className="text-brand-300" /> {company.name} ({company.code})
                </span>
              )}
              {membership?.designation && <span>Designation: {membership.designation}</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Personal Info, Preferences & Security */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 shadow-editorial space-y-5">
            <div>
              <h2 className="text-lg font-extrabold text-espresso-900">Personal Information</h2>
              <p className="text-xs text-espresso-500">
                Personal details apply across all workspaces you belong to without modifying company settings.
              </p>
            </div>

            <ImageUploader
              variant="avatar"
              label="Profile Picture"
              description="Displayed across your top navigation menu, account dropdown, and team directory."
              helperText="PNG, JPG or WEBP. Maximum 2 MB."
              imageUrl={savedAvatarUrl}
              localPreviewUrl={stagedAvatar.previewUrl}
              pendingRemoval={stagedAvatar.remove}
              fallbackInitials={(user?.displayName || user?.name || 'U').slice(0, 2).toUpperCase()}
              uploading={avatarUploading}
              uploadProgress={stagedAvatar.progress}
              uploadError={stagedAvatar.error}
              onSelectFile={handleAvatarSelect}
              onInvalidFile={handleAvatarCancel}
              onRemove={handleAvatarStageRemove}
              onSaveStaged={handleAvatarSaveOnly}
              onCancelStaged={handleAvatarCancel}
              saveLabel="Save Picture"
            />

            <form onSubmit={handleSavePersonal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-semibold"
                  />
                  {profileErrors.name && <p className="text-xs text-red-600 mt-1">{profileErrors.name}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Preferred Display Name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Optional short name"
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Personal Mobile Number</label>
                  <div className="relative">
                    <Phone size={14} className="absolute left-3 top-3 text-espresso-400" />
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9876543210"
                      className="w-full pl-9 pr-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                    />
                  </div>
                  {profileErrors.phone && <p className="text-xs text-red-600 mt-1">{profileErrors.phone}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Email Address (Verified)</label>
                  <input
                    type="email"
                    value={user?.email || ''}
                    disabled
                    readOnly
                    className="w-full px-3.5 py-2.5 bg-espresso-100 border border-espresso-200 rounded-xl text-sm text-espresso-500 cursor-not-allowed"
                  />
                  <p className="text-[10px] text-espresso-400 mt-1">Sign-in email cannot be replaced without verified re-authentication.</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                {isPersonalDirty && (
                  <button
                    type="button"
                    disabled={profileSaving || avatarUploading}
                    onClick={handleCancelPersonal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-espresso-200 bg-white hover:bg-espresso-50 text-espresso-700 text-xs font-bold disabled:opacity-50"
                  >
                    <RotateCcw size={13} /> Cancel Changes
                  </button>
                )}
                <button
                  type="submit"
                  disabled={profileSaving || avatarUploading}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold shadow-terracotta disabled:opacity-50"
                >
                  <Save size={14} /> {profileSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>

          {/* Personal Preferences */}
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 shadow-editorial space-y-4">
            <div className="flex items-center gap-2">
              <Sliders size={18} className="text-brand-600" />
              <div>
                <h2 className="text-base font-extrabold text-espresso-900">Personal Preferences</h2>
                <p className="text-xs text-espresso-500">Applies only to your view without affecting company accounting or other users.</p>
              </div>
            </div>

            <form onSubmit={handleSavePreferences} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold uppercase text-espresso-700 mb-1">Date Format</label>
                  <select value={dateFormat} onChange={(e) => setDateFormat(e.target.value)} className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl">
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold uppercase text-espresso-700 mb-1">Timezone</label>
                  <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl">
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold uppercase text-espresso-700 mb-1">
                    Default Warehouse ({company?.code || 'Workspace'})
                  </label>
                  <select value={defaultWarehouseId || ''} onChange={(e) => setDefaultWarehouseId(e.target.value)} className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl">
                    <option value="">No preference</option>
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name} ({w.code})</option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-espresso-800 cursor-pointer">
                <input type="checkbox" checked={Boolean(emailAlerts)} onChange={(e) => setEmailAlerts(e.target.checked)} className="accent-brand-600" />
                Receive operational alert notifications for my account
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={prefsSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-espresso-200 bg-white hover:bg-espresso-50 text-xs font-bold text-espresso-800"
                >
                  <Save size={13} /> {prefsSaving ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </form>
          </div>

          {/* Security & Password */}
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 shadow-editorial space-y-5">
            <div className="flex items-center gap-2">
              <Lock size={18} className="text-brand-600" />
              <div>
                <h2 className="text-base font-extrabold text-espresso-900">Security &amp; Password</h2>
                <p className="text-xs text-espresso-500">Update your password and review genuine account security timestamps</p>
              </div>
            </div>

            {user?.googleLinked && !user?.hasPassword && (
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
                Your account signs in with Google Single Sign-On and does not currently have a local password. You may optionally set one below without a current password.
              </div>
            )}

            <form onSubmit={handleSavePassword} className="space-y-4">
              {requiresCurrentPassword && (
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Current Password</label>
                  <div className="relative">
                    <input
                      type={showCurrentPw ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 bg-white border border-espresso-200 rounded-xl text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((s) => !s)}
                      aria-label="Toggle current password visibility"
                      className="absolute right-3 top-2.5 text-espresso-400"
                    >
                      {showCurrentPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">New Password</label>
                  <div className="relative">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 bg-white border border-espresso-200 rounded-xl text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((s) => !s)}
                      aria-label="Toggle new password visibility"
                      className="absolute right-3 top-2.5 text-espresso-400"
                    >
                      {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {newPassword && (
                    <div className="mt-1.5 space-y-1">
                      <div className="h-1.5 bg-espresso-100 rounded-full overflow-hidden">
                        <div className={`h-full ${strength.color}`} style={{ width: `${strength.pct}%` }} />
                      </div>
                      <span className="text-[10px] font-bold text-espresso-600">Strength: {strength.label} (min 6 characters)</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Confirm New Password</label>
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              {passwordError && <p className="text-xs font-semibold text-red-600">{passwordError}</p>}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={passwordSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-espresso-900 hover:bg-espresso-800 text-cream text-xs font-bold disabled:opacity-50"
                >
                  <Lock size={13} /> {passwordSaving ? 'Updating...' : 'Save Password'}
                </button>
              </div>
            </form>

            <div className="pt-4 border-t border-espresso-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-espresso-400 block">Auth Method</span>
                <strong className="text-espresso-800">{user?.authMethod || 'PASSWORD'}</strong>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-espresso-400 block">Account Created</span>
                <strong className="font-mono text-espresso-800">
                  {user?.createdAt ? new Date(user.createdAt).toLocaleDateString('en-IN') : '—'}
                </strong>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-espresso-400 block">Last Password Change</span>
                <strong className="font-mono text-espresso-800">
                  {user?.passwordChangedAt ? new Date(user.passwordChangedAt).toLocaleDateString('en-IN') : 'Not changed'}
                </strong>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-espresso-400 block">Last Successful Login</span>
                <strong className="font-mono text-espresso-800">
                  {user?.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString('en-IN') : '—'}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Right 5 cols: Read-Only Work Information */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 shadow-editorial space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-espresso-900">Work Information (Read-Only)</h2>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-espresso-100 text-espresso-600">
                Managed by Admin
              </span>
            </div>

            <div className="space-y-3 text-xs bg-espresso-50/70 border border-espresso-200 rounded-2xl p-4">
              <div className="flex justify-between">
                <span className="text-espresso-500">Active Company</span>
                <strong className="text-espresso-900">{company?.name || '—'}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-espresso-500">Company Code</span>
                <strong className="font-mono text-espresso-900">{company?.code || '—'}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-espresso-500">Employee ID</span>
                <strong className="font-mono text-espresso-900">{membership?.employeeId || '—'}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-espresso-500">Designation</span>
                <strong className="text-espresso-900">{membership?.designation || '—'}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-espresso-500">Company Role</span>
                <strong className="text-brand-700">{roleLabel}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-espresso-500">Joined Company</span>
                <strong className="font-mono text-espresso-900">
                  {membership?.joinedAt ? new Date(membership.joinedAt).toLocaleDateString('en-IN') : '—'}
                </strong>
              </div>
            </div>

            <div>
              <span className="text-[10px] font-extrabold uppercase text-espresso-500 block mb-1.5">
                Assigned Warehouses
              </span>
              {(membership?.warehouseAccessMode || ((membership?.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL')) === 'ALL' ? (
                <div className="p-3 rounded-xl bg-white border border-espresso-200 text-xs font-semibold text-espresso-800 flex items-center gap-2">
                  <MapPin size={14} className="text-brand-600" /> All Company Warehouses
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(membership?.warehouseIds || []).map((w) => (
                    <span key={w._id || w} className="px-2.5 py-1 rounded-xl bg-brand-50 text-brand-700 border border-brand-200 text-xs font-semibold">
                      {w.name || w} {w.code ? `(${w.code})` : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <span className="text-[10px] font-extrabold uppercase text-espresso-500 block mb-1.5">
                Effective Permissions
              </span>
              <ul className="space-y-1.5 bg-white border border-espresso-200 rounded-2xl p-3.5 text-xs">
                {(WORK_PERMISSIONS[effectiveRole] || []).map((perm) => (
                  <li key={perm} className="flex items-start gap-2 text-espresso-700">
                    <CheckCircle2 size={13} className="text-emerald-600 shrink-0 mt-0.5" />
                    <span>{perm}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Profile;
