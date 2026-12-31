'use client';

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations, useLocale } from 'next-intl';
import { useSupabaseSession as useSession } from "@/hooks/useSupabaseSession";
import AuthenticatedLayout from '@/components/AuthenticatedLayout';
import { 
    User, Lock, LayoutGrid, Bell, CreditCard, ShieldCheck, 
    HelpCircle, Check, Sparkles, Bot 
} from 'lucide-react';
import { getTrialStatus, isExplorer as checkIsExplorer, isSubscriptionActive } from '@/lib/auth/subscription';
import SettingsGeneralTab from './components/SettingsGeneralTab';
import SettingsSecurityTab from './components/SettingsSecurityTab';
import SettingsModulesTab from './components/SettingsModulesTab';
import SettingsNotificationsTab from './components/SettingsNotificationsTab';
import SettingsBillingTab from './components/SettingsBillingTab';
import SettingsAffiliateTab from './components/SettingsAffiliateTab';
import SettingsPrivacyTab from './components/SettingsPrivacyTab';
import SettingsHelpTab from './components/SettingsHelpTab';
import SettingsMcpTab from './components/SettingsMcpTab';
import { isAdminUser } from '@/lib/auth/admin';
import AdminAffiliatePortal from '@/components/affiliate/AdminAffiliatePortal';

export default function SettingsPage() {
    const t = useTranslations();
    const locale = useLocale();
    const [activeTab, setActiveTab] = useState<string>('general');
    const { data: session, status } = useSession();
    // User subscription details from DB
    const [userData, setUserData] = useState<any>(null);
    const isAdmin = isAdminUser(session?.user || userData);

    const searchParams = useSearchParams();

    useEffect(() => {
        const tab = searchParams.get('tab');
        const view = searchParams.get('view');
        if ((tab === 'admin' || view === 'admin') && isAdmin) {
            setActiveTab('admin');
        } else if (tab && ['admin', 'general', 'security', 'modules', 'mcp', 'notifications', 'billing', 'affiliate', 'privacy', 'help'].includes(tab)) {
            setActiveTab(tab);
        }
    }, [searchParams, isAdmin]);

    const handleTabChange = (tabId: string) => {
        setActiveTab(tabId);
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tabId);
        window.history.pushState({}, '', url.pathname + url.search);
    };

    // Profile state
    const [name, setName] = useState('Alexander');
    const [email, setEmail] = useState('alexander@tranvas.com');

    // Security state
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');

    // Save notification
    const [savedMsg, setSavedMsg] = useState(false);

    // Modules state
    const [modules, setModules] = useState<Record<string, boolean>>({
        habit: true,
        planner: true,
        finance: true,
        journal: true,
        calendar: true,
        job: true,
        goal: true,
    });

    // User subscription details from DB
    // (session, status and userData declared above)

    useEffect(() => {
        const fetchUserData = async () => {
            if (status === 'authenticated') {
                try {
                    const res = await fetch('/api/user');
                    if (res.ok) {
                        const data = await res.json();
                        setUserData(data);
                        setName(data.name || '');
                        setEmail(data.email || '');
                        if (data.settings?.modules) {
                            setModules(prev => ({ ...prev, ...data.settings.modules }));
                        }
                    }
                } catch (error) {
                    console.error('Failed to fetch user data:', error);
                }
            }
        };
        fetchUserData();
    }, [status]);

    const toggleModule = async (key: string) => {
        const nextModules = { ...modules, [key]: !modules[key] };
        setModules(nextModules);
        try {
            await fetch('/api/user', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ settings: { modules: nextModules } })
            });
            setSavedMsg(true);
            setTimeout(() => setSavedMsg(false), 2000);
        } catch (error) {
            console.error('Failed to update modules:', error);
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await fetch('/api/user', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
            setSavedMsg(true);
            setTimeout(() => setSavedMsg(false), 3000);
            window.dispatchEvent(new Event('auth_change'));
        } catch (error) {
            console.error('Failed to update profile:', error);
        }
    };

    const user = userData ? {
        name: userData.name,
        email: userData.email,
        plan_type: userData.planType || 'Explorer',
        is_premium: userData.isPremium || false,
        premium_until: userData.premiumUntil,
        created_at: userData.createdAt || session?.user?.created_at,
        trial_started_at: userData.trialStartedAt || (session?.user as any)?.trialStartedAt,
        trial_ends_at: userData.trialEndsAt || (session?.user as any)?.trialEndsAt,
    } : {
        name,
        email,
        plan_type: 'Explorer',
        is_premium: false,
        premium_until: null,
        created_at: session?.user?.created_at,
        trial_started_at: (session?.user as any)?.trialStartedAt,
        trial_ends_at: (session?.user as any)?.trialEndsAt,
    };

    const trial = getTrialStatus(user);
    const isExplorer = checkIsExplorer(user);
    const planLabel = trial.isActive 
        ? (locale === 'id' ? `Free (Trial ${trial.daysRemaining} Hari Tersisa)` : `Free (${trial.daysRemaining}d Trial Left)`)
        : isExplorer 
            ? 'Explorer' 
            : (user.plan_type || 'Explorer');

    const premiumUntilFormatted = (() => {
        const raw = user?.premium_until || (trial.isActive ? trial.trialEndsAt : null);
        if (!raw) return null;
        const loc = locale === 'id' ? 'id-ID' : 'en-US';
        return new Date(raw).toLocaleDateString(loc, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        });
    })();

    const tabs = [
        ...(isAdmin ? [{ 
            id: 'admin', 
            label: locale === 'id' ? 'Konsol Admin' : 'Admin Console', 
            icon: ShieldCheck, 
            badge: 'ADMIN' 
        }] : []),
        { id: 'general', label: t('settings_nav_general'), icon: User },
        { id: 'security', label: t('settings_nav_security'), icon: Lock },
        { id: 'modules', label: t('settings_nav_modules'), icon: LayoutGrid },
        { id: 'mcp', label: locale === 'id' ? 'AI Agent / MCP' : 'AI Agent / MCP', icon: Bot },
        { id: 'notifications', label: t('settings_nav_notifications'), icon: Bell },
        { id: 'billing', label: t('settings_nav_billing'), icon: CreditCard },
        { id: 'affiliate', label: t('settings_nav_affiliate') || (locale === 'id' ? 'Program Afiliasi (60%)' : 'Affiliate Program (60%)'), icon: Sparkles },
        { id: 'privacy', label: t('settings_nav_privacy'), icon: ShieldCheck },
        { id: 'help', label: t('settings_nav_help'), icon: HelpCircle },
    ];

    const tabMeta: Record<string, { title: string; subtitle: string }> = {
        admin: { 
            title: locale === 'id' ? 'Konsol Administrasi Platform' : 'Platform Administrator Console', 
            subtitle: locale === 'id' ? 'Pusat kendali eksekutif, persetujuan penarikan saldo, direktori mitra afiliasi, dan audit finansial.' : 'Executive control center, payout disbursement approvals, partner affiliate directory, and financial audits.' 
        },
        general: { title: t('settings_page_general_title'), subtitle: t('settings_page_general_subtitle') },
        security: { title: t('settings_page_security_title'), subtitle: t('settings_page_security_subtitle') },
        modules: { title: t('settings_page_modules_title'), subtitle: t('settings_page_modules_subtitle') },
        mcp: {
            title: locale === 'id' ? 'AI Agent & MCP Server' : 'AI Agent & MCP Server',
            subtitle: locale === 'id' ? 'Kelola token akses MCP untuk menghubungkan AI agent ke 8 tab Tranvas.' : 'Manage personal MCP access tokens to connect AI agents to all 8 Tranvas tabs.',
        },
        notifications: { title: t('settings_page_notifications_title'), subtitle: t('settings_page_notifications_subtitle') },
        billing: { title: t('settings_page_billing_title'), subtitle: t('settings_page_billing_subtitle') },
        affiliate: { title: t('settings_page_affiliate_title') || 'Program Partner & Afiliasi (60% Recurring)', subtitle: t('settings_page_affiliate_subtitle') || 'Komisi 60% recurring bulanan, link referral unik, dan manajemen penarikan saldo.' },
        privacy: { title: t('settings_page_privacy_title'), subtitle: t('settings_page_privacy_subtitle') },
        help: { title: t('settings_page_help_title'), subtitle: t('settings_page_help_subtitle') },
    };

    return (
        <AuthenticatedLayout>
            <div className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-10 py-6 sm:py-10 pb-28">
                
                {/* Unified Settings Header */}
                <div className="mb-6 sm:mb-8">
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                        {locale === 'id' ? 'Pengaturan' : 'Settings'}
                    </h1>
                    <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 font-medium mt-1">
                        {locale === 'id' 
                            ? 'Kelola preferensi akun, keamanan, sistem modul, paket, dan program afiliasi Anda.' 
                            : 'Manage your account preferences, security, active modules, billing, and affiliate program.'}
                    </p>
                </div>

                {/* Tab Navigation */}
                <div className="relative z-20 -mx-3 sm:mx-0 mb-6 sm:mb-8">
                    <div className="px-3 sm:px-0">
                        <div className="bg-white/80 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-800/70 rounded-2xl shadow-sm">
                            <nav className="flex items-center gap-1 overflow-x-auto no-scrollbar px-2 py-2">
                                {tabs.map((tab) => {
                                    const Icon = tab.icon;
                                    const isActive = activeTab === tab.id;
                                    const isAdminTab = tab.id === 'admin';
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => handleTabChange(tab.id)}
                                            className={`shrink-0 px-3.5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
                                                isActive
                                                    ? (isAdminTab 
                                                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/30 dark:shadow-none'
                                                        : 'bg-indigo-600 text-white shadow-md shadow-indigo-200/30 dark:shadow-none')
                                                    : (isAdminTab 
                                                        ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 font-bold border border-emerald-500/30'
                                                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60')
                                            }`}
                                        >
                                            <Icon size={16} className={isAdminTab && !isActive ? 'text-emerald-600 dark:text-emerald-400' : ''} />
                                            <span>{tab.label}</span>
                                            {(tab as any).badge && (
                                                <span className={`text-[8.5px] font-black uppercase px-1.5 py-0.5 rounded-full ${
                                                    isActive 
                                                        ? 'bg-white/20 text-white' 
                                                        : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                                }`}>
                                                    {(tab as any).badge}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </nav>
                        </div>
                    </div>
                </div>

                {/* Save Feedback Banner */}
                {savedMsg && (
                    <div className="mb-6 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center gap-3 animate-in fade-in duration-300">
                        <Check size={18} />
                        <span className="text-sm font-bold">{t('settings_saved_success')}</span>
                    </div>
                )}

                {/* Tab Content Box */}
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-4 sm:p-8 lg:p-10 shadow-sm">
                    {activeTab === 'general' && (
                        <SettingsGeneralTab 
                            name={name} 
                            setName={setName} 
                            email={email} 
                            setEmail={setEmail} 
                            onSave={handleSave} 
                        />
                    )}

                    {activeTab === 'security' && (
                        <SettingsSecurityTab 
                            currentPassword={currentPassword} 
                            setCurrentPassword={setCurrentPassword} 
                            newPassword={newPassword} 
                            setNewPassword={setNewPassword} 
                            confirmPassword={confirmPassword} 
                            setConfirmPassword={setConfirmPassword} 
                            onSave={handleSave} 
                        />
                    )}

                    {activeTab === 'modules' && (
                        <SettingsModulesTab 
                            modules={modules} 
                            onToggleModule={toggleModule} 
                        />
                    )}

                    {activeTab === 'mcp' && (
                        <SettingsMcpTab />
                    )}

                    {activeTab === 'notifications' && (
                        <SettingsNotificationsTab 
                            userEmail={email}
                            initialSettings={userData?.settings?.notifications}
                        />
                    )}

                    {activeTab === 'billing' && (
                        <SettingsBillingTab 
                            planLabel={planLabel} 
                            trial={trial} 
                            isPremium={user.is_premium} 
                            isExplorer={isExplorer} 
                            premiumUntilFormatted={premiumUntilFormatted} 
                        />
                    )}

                    {activeTab === 'admin' && isAdmin && (
                        <AdminAffiliatePortal />
                    )}

                    {activeTab === 'affiliate' && (
                        <SettingsAffiliateTab />
                    )}

                    {activeTab === 'privacy' && (
                        <SettingsPrivacyTab />
                    )}

                    {activeTab === 'help' && (
                        <SettingsHelpTab />
                    )}
                </div>
            </div>
        </AuthenticatedLayout>
    );
}
