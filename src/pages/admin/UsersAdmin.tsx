import React, { useState, useEffect, useMemo } from 'react';
import { collection, query, getDocs, getDoc, orderBy, doc, updateDoc, deleteDoc, setDoc, serverTimestamp, where, addDoc, arrayUnion, deleteField } from 'firebase/firestore';
import { db, auth, rtdb, handleFirestoreError, OperationType, getActiveDatabaseId, setActiveDatabaseId, triggerSystemSignal } from '../../firebase';
import { sendPushRequest } from '../../firebaseMessaging';
import { ref as dbRef, set as dbSet } from 'firebase/database';
import { Search, Filter, Check, X, Trash2, Eye, EyeOff, CheckCircle2, AlertCircle, Clock, Upload, RotateCcw, RefreshCw, Lock } from 'lucide-react';
import BrandingLogo from '../../components/BrandingLogo';
import CustomDropdown from '../../components/CustomDropdown';
import { getStudentAccessCode } from '../../utils/courseServer';
import RowActionsDropdown, { actionIcons } from '../../components/admin/RowActionsDropdown';
import ConfirmDialog from '../../components/ConfirmDialog';
import SlideOver from '../../components/admin/SlideOver';
import { Course } from '../../types';
import { supabase, getStoragePublicUrl } from '../../lib/supabase';
import { uploadToCloudinary } from '../../utils/cloudinary';
import { rejectSubmissionMedia } from '../../lib/cloudinaryService';
import { coursesStore } from '../../utils/coursesStore';
import { safeStorage } from '../../utils/safeStorage';
import { showCiyaToast } from '../../components/CiyaToast';

function getFirestoreTime(timestamp: any): number {
  if (!timestamp) return 0;
  try {
    if (typeof timestamp.toDate === 'function') {
      return timestamp.toDate().getTime();
    }
    if (timestamp.seconds !== undefined) {
      return timestamp.seconds * 1000;
    }
    const d = new Date(timestamp);
    if (!isNaN(d.getTime())) {
      return d.getTime();
    }
  } catch (e) {
    console.error(e);
  }
  return 0;
}

function formatFirestoreDateTime(timestamp: any): string {
  if (!timestamp) return '-';
  try {
    if (typeof timestamp.toDate === 'function') {
      return timestamp.toDate().toLocaleString();
    }
    if (timestamp.seconds !== undefined) {
      return new Date(timestamp.seconds * 1000).toLocaleString();
    }
    const d = new Date(timestamp);
    if (!isNaN(d.getTime())) {
      return d.toLocaleString();
    }
  } catch (e) {
    console.error(e);
  }
  return '-';
}

interface UserProfile {
  id: string;
  email: string;
  fullName?: string;
  gender?: string;
  whatsapp?: string;
  state?: string;
  intent: string;
  experience: string;
  courseType?: string;
  pathwaySelection?: string;
  pathwayReason?: string;
  pathwayExperience?: string;
  recommendedPath: string;
  goal: string;
  availability: string;
  referralCode?: string;
  myReferralCode?: string;
  isActivated?: boolean;
  referralsCount?: number;
  approvalStatus?: string;
  isDashboardUnlocked?: boolean;
  hasYearBadge?: boolean;
  membershipId?: string;
  badgePurchaseDate?: number;
  badgeExpiryDate?: number;
  badgePaymentRequestStatus?: string;
  createdAt: any;
  ageRange?: string;
  educationLevel?: string;
  learningTool?: string;
  cohort?: string;
  registeredCourses?: string[];
  completedCoursesOverride?: string[];
  progress?: any;
  manualDayUnlock?: {
    [courseId: string]: {
      [dayIndex: number]: boolean;
    };
  };
}

// Badge expiry in milliseconds, mirroring the student dashboard's expiry logic:
// badgeExpiryDate if set, else badgePurchaseDate + 30 days, else 0 (unknown).
const badgeExpiryMs = (u: any): number => {
  let exp: any = u?.badgeExpiryDate;
  if (exp && typeof exp === 'object' && typeof exp.seconds === 'number') exp = exp.seconds * 1000;
  if (typeof exp === 'string') { const p = Date.parse(exp); exp = isNaN(p) ? 0 : p; }
  if (typeof exp !== 'number') exp = 0;
  if (!exp && u?.badgePurchaseDate) {
    let p: any = u.badgePurchaseDate;
    if (p && typeof p === 'object' && typeof p.seconds === 'number') p = p.seconds * 1000;
    exp = typeof p === 'number' ? p + 30 * 24 * 60 * 60 * 1000 : 0;
  }
  return typeof exp === 'number' ? exp : 0;
};

export default function UsersAdmin() {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [allCourses, setAllCourses] = useState<Course[]>([]);

  // Keep the course catalog (and the tier classification built from it)
  // current when the shared course store hydrates or changes mid-session.
  useEffect(() => {
    const pick = () => setAllCourses(coursesStore.getCourses() as Course[]);
    pick();
    return coursesStore.subscribe(pick);
  }, []);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Clipboard copy state
  const onboardingUrl = `https://ciyaacademy.netlify.app/dashboard`;
  const [copiedLink, setCopiedLink] = useState(false);
  
  const handleCopyLink = () => {
    navigator.clipboard.writeText(onboardingUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Filters
  const [filterState, setFilterState] = useState('');
  const [filterCourse, setFilterCourse] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterApproval, setFilterApproval] = useState('');
  const [filterGender, setFilterGender] = useState('');
  const [sortDate, setSortDate] = useState('desc');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterCohort, setFilterCohort] = useState('All');
  const [filterTierCourse, setFilterTierCourse] = useState('');
  // Beginner / Advanced / Masterclass view switch for the Students & Stats section.
  const [tierFilter, setTierFilter] = useState<'beginner' | 'advanced' | 'masterclass'>('beginner');
  const [pendingDeleteUser, setPendingDeleteUser] = useState<{ id: string; name: string } | null>(null);
  const [filterAgeRange, setFilterAgeRange] = useState('');
  const [filterEducationLevel, setFilterEducationLevel] = useState('');
  const [filterLearningTool, setFilterLearningTool] = useState('');

  // Cohorts State
  const [cohortsConfig, setCohortsConfig] = useState<{ activeCohort: string; cohortsList: string[]; onboardingActive: boolean }>({
    activeCohort: 'Cohort 1',
    cohortsList: ['Cohort 1'],
    onboardingActive: false,
  });
  const [newCohortName, setNewCohortName] = useState('');
  const [isCreatingCohort, setIsCreatingCohort] = useState(false);

  // Auto-approval settings state
  const [autoApprovalEnabled, setAutoApprovalEnabled] = useState(false);
  const [isUpdatingAutoApproval, setIsUpdatingAutoApproval] = useState(false);

  // App-only access enforcement (stored in its own settings document so no
  // other settings writer clobbers it)
  const [appGateEnforced, setAppGateEnforced] = useState(false);
  const [isUpdatingAppGate, setIsUpdatingAppGate] = useState(false);

  const handleToggleAutoApproval = async () => {
    setIsUpdatingAutoApproval(true);
    const newValue = !autoApprovalEnabled;
    try {
      await setDoc(doc(db, 'settings', 'app'), {
        autoApprovalEnabled: newValue,
        updatedAt: serverTimestamp()
      }, { merge: true });
      setAutoApprovalEnabled(newValue);
      
      // Trigger system signal so students dashboards react instantly to the changes in real-time
      try {
        await triggerSystemSignal('settings');
      } catch (sigErr) {
        console.warn("Could not trigger system signal:", sigErr);
      }
      
      showCiyaToast(`Automatic student approval setting is now successfully turned ${newValue ? 'ON' : 'OFF'}! 🎉`);
    } catch (err: any) {
      console.error("Error updating auto-approval setting:", err);
      showCiyaToast(`Could not update auto-approval setting: ${err?.message || err}`);
    } finally {
      setIsUpdatingAutoApproval(false);
    }
  };

  const handleCreateCohort = async () => {
    if (!newCohortName.trim()) {
      showCiyaToast("Please enter a valid cohort name.");
      return;
    }
    const sanitized = newCohortName.trim();
    if (cohortsConfig.cohortsList.includes(sanitized)) {
      showCiyaToast("This cohort already exists!");
      return;
    }
    setIsCreatingCohort(true);
    try {
      const updatedList = [...cohortsConfig.cohortsList, sanitized];
      const newActive = sanitized;
      
      await setDoc(doc(db, 'settings', 'cohorts'), {
        activeCohort: newActive,
        cohortsList: updatedList,
        onboardingActive: cohortsConfig.onboardingActive
      }, { merge: true });
      setCohortsConfig({ activeCohort: newActive, cohortsList: updatedList, onboardingActive: cohortsConfig.onboardingActive });
      setNewCohortName('');
      showCiyaToast(`Cohort "${sanitized}" created successfully! It is now the ACTIVE cohort for new registrations.`);
    } catch (err) {
      console.error("Error creating cohort:", err);
      showCiyaToast("Failed to create cohort. Check administrative database permissions.");
    } finally {
      setIsCreatingCohort(false);
    }
  };

  const handleChangeActiveCohort = async (newActive: string) => {
    try {
      await setDoc(doc(db, 'settings', 'cohorts'), {
        activeCohort: newActive,
        cohortsList: cohortsConfig.cohortsList,
        onboardingActive: cohortsConfig.onboardingActive
      }, { merge: true });
      setCohortsConfig(prev => ({ ...prev, activeCohort: newActive }));
      showCiyaToast(`Active cohort updated to: ${newActive}`);
    } catch (err) {
      console.error("Error updating active cohort:", err);
      showCiyaToast("Failed to update active cohort.");
    }
  };

  const handleToggleOnboardingActive = async () => {
    const next = !cohortsConfig.onboardingActive;
    try {
      await setDoc(doc(db, 'settings', 'cohorts'), {
        activeCohort: cohortsConfig.activeCohort,
        cohortsList: cohortsConfig.cohortsList,
        onboardingActive: next
      }, { merge: true });
      setCohortsConfig(prev => ({ ...prev, onboardingActive: next }));
      showCiyaToast(next
        ? `Registration intake is now OPEN for ${cohortsConfig.activeCohort}. "Start for Free" buttons send new students straight into the onboarding signup form.`
        : `Registration intake is now CLOSED. "Start for Free" buttons send new students to the waiting list.`);
    } catch (err) {
      console.error("Error updating registration intake toggle:", err);
      showCiyaToast("Failed to update registration status.");
    }
  };

  const handleToggleAppGate = async () => {
    const next = !appGateEnforced;
    setIsUpdatingAppGate(true);
    try {
      await setDoc(doc(db, 'settings', 'appAccess'), {
        enforceAppOnly: next,
        updatedAt: serverTimestamp()
      }, { merge: true });
      setAppGateEnforced(next);
      showCiyaToast(next
        ? `App-only access is now ON. On phones, the course portal only opens inside the installed CIYA app (mobile browsers are refused server-side on every request). Desktop browsers and the installed app are unaffected, and the landing page plus all forms stay open on the web.`
        : `App-only access is now OFF. The course portal can be opened through the web on both mobile and desktop.`);
    } catch (err) {
      console.error("Error updating app-only access toggle:", err);
      showCiyaToast("Failed to update the app-only access setting.");
    } finally {
      setIsUpdatingAppGate(false);
    }
  };

  // Actions Toggle & States
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [detailAccessCode, setDetailAccessCode] = useState<{ uid: string; ciyaCode?: string; usedForCourseId?: string } | null>(null);

  useEffect(() => {
    if (!detailUserId) { setDetailAccessCode(null); return; }
    let cancelled = false;
    getStudentAccessCode(detailUserId).then((res) => {
      if (!cancelled && res) setDetailAccessCode({ uid: detailUserId, ...res });
    });
    return () => { cancelled = true; };
  }, [detailUserId]);
  const [actionLoading, setActionLoading] = useState<Record<string, 'approve' | 'disapprove' | 'delete' | null>>({});
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // States for controlled admin course switching
  const [selectedCourses, setSelectedCourses] = useState<Record<string, string>>({});
  const [clearProgressMap, setClearProgressMap] = useState<Record<string, boolean>>({});
  const [courseSwitchConfirmId, setCourseSwitchConfirmId] = useState<string | null>(null);

  // Local states for activation code controls
  const [accessCodes, setAccessCodes] = useState<Record<string, string>>({});
  const [purgingLegacy, setPurgingLegacy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkOp, setBulkOp] = useState<'approve' | 'disapprove' | 'delete' | null>(null);
  const [pendingBulkDelete, setPendingBulkDelete] = useState(false);

  // Admins state & Super Admin check
  const [admins, setAdmins] = useState<string[]>([]);
  const [adminsData, setAdminsData] = useState<Record<string, { email: string, role?: string, permissions?: string[] }>>({});
  const [adminDrafts, setAdminDrafts] = useState<Record<string, { role: string, permissions: string[] }>>({});
  const [savingAdminId, setSavingAdminId] = useState<string | null>(null);
  const isSuperAdmin = auth.currentUser?.email?.toLowerCase() === 'developermike5@gmail.com';

  const cachedUserStr = safeStorage.getItem('ciya_cached_user');
  let userDetails: any = null;
  try {
    if (cachedUserStr) {
      userDetails = JSON.parse(cachedUserStr);
    }
  } catch (e) { }

  const isSuperAdminLocal = userDetails?.email?.toLowerCase() === 'developermike5@gmail.com' || userDetails?.role === 'super_admin';
  const hasBrandingPermission = isSuperAdminLocal || userDetails?.permissions?.includes('manage_branding');

  // Logo upload state
  const [logoUploading, setLogoUploading] = useState(false);
  const [currentLogo, setCurrentLogo] = useState<string | null>(() => {
    return safeStorage.getItem('ciya_brand_logo');
  });

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      showCiyaToast("Please select an image smaller than 2MB.");
      return;
    }

    setLogoUploading(true);
    try {
      const uploadRes = await uploadToCloudinary(file, 'branding');
      const publicUrl = uploadRes.url;

      await setDoc(doc(db, 'settings', 'app'), {
        logo: publicUrl,
        updatedAt: serverTimestamp()
      }, { merge: true });

      safeStorage.setItem('ciya_brand_logo', publicUrl);
      setCurrentLogo(publicUrl);
      showCiyaToast("Website branding logo updated and synchronized successfully via Cloudinary! 🎉");
    } catch (err: any) {
      console.error("Error saving brand logo to Supabase storage / Firestore:", err);
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64String = reader.result as string;
        try {
          await setDoc(doc(db, 'settings', 'app'), {
            logo: base64String,
            updatedAt: serverTimestamp()
          }, { merge: true });

          safeStorage.setItem('ciya_brand_logo', base64String);
          setCurrentLogo(base64String);
          showCiyaToast("Website branding logo synchronized successfully (Local Fallback)! 🎉");
        } catch (subErr) {
          console.error("Local fallback logo save error:", subErr);
          showCiyaToast("Could not save branding logo to database settings. Check permission rules.");
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setLogoUploading(false);
    }
  };

  const handleResetLogo = async () => {
    if (!window.confirm("Are you sure you want to reset to the default CIYA text logo?")) return;
    setLogoUploading(true);
    try {
      await setDoc(doc(db, 'settings', 'app'), {
        logo: null,
        updatedAt: serverTimestamp()
      }, { merge: true });
      safeStorage.removeItem('ciya_brand_logo');
      setCurrentLogo(null);
      showCiyaToast("Website logo reset to default.");
    } catch (err) {
      console.error("Error resetting brand logo:", err);
      showCiyaToast("Error resetting logo.");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleToggleAdminStatus = async (targetUser: UserProfile) => {
    if (!isSuperAdmin) {
      showCiyaToast("Only the super admin can manage administrator privileges.");
      return;
    }
    const isAdminCurrently = admins.includes(targetUser.id);
    try {
      if (isAdminCurrently) {
        if (targetUser.email?.toLowerCase() === 'developermike5@gmail.com') {
          showCiyaToast("Cannot demote the super admin!");
          return;
        }
        await deleteDoc(doc(db, 'admins', targetUser.id));
        setAdmins(prev => prev.filter(id => id !== targetUser.id));
        setAdminsData(prev => {
          const updated = { ...prev };
          delete updated[targetUser.id];
          return updated;
        });
        setAdminDrafts(prev => {
          const next = { ...prev };
          delete next[targetUser.id];
          return next;
        });
        showCiyaToast(`${targetUser.fullName || 'User'} has been removed from CIYA admins.`);
      } else {
        const newAdmin = {
          email: targetUser.email,
          role: 'CIYA Admin',
          permissions: ['manage_courses'] // Default permission
        };
        await setDoc(doc(db, 'admins', targetUser.id), newAdmin);
        setAdmins(prev => [...prev, targetUser.id]);
        setAdminsData(prev => ({
          ...prev,
          [targetUser.id]: newAdmin
        }));
        showCiyaToast(`${targetUser.fullName || 'User'} has been upgraded to a CIYA Admin! Now configure custom permissions and titles below, then click Save.`);
      }
    } catch (e) {
      console.error("Error managing admin privileges:", e);
      showCiyaToast("Could not update admin privilege. Check database rules.");
    }
  };

  const getAdminRoleValue = (userId: string) => {
    if (adminDrafts[userId]?.role !== undefined) {
      return adminDrafts[userId].role;
    }
    return adminsData[userId]?.role || 'CIYA Admin';
  };

  const getAdminPermissionsValue = (userId: string) => {
    if (adminDrafts[userId]?.permissions !== undefined) {
      return adminDrafts[userId].permissions;
    }
    return adminsData[userId]?.permissions || [];
  };

  const handleDraftRoleChange = (userId: string, value: string) => {
    setAdminDrafts(prev => ({
      ...prev,
      [userId]: {
        role: value,
        permissions: getAdminPermissionsValue(userId)
      }
    }));
  };

  const handleDraftTogglePermission = (userId: string, permission: string) => {
    const currentList = getAdminPermissionsValue(userId);
    const updatedList = currentList.includes(permission)
      ? currentList.filter(p => p !== permission)
      : [...currentList, permission];
    setAdminDrafts(prev => ({
      ...prev,
      [userId]: {
        role: getAdminRoleValue(userId),
        permissions: updatedList
      }
    }));
  };

  const handleSaveAdminPrivileges = async (userId: string, email: string) => {
    const role = getAdminRoleValue(userId).trim();
    const permissions = getAdminPermissionsValue(userId);

    if (!role) {
      showCiyaToast("Admin Role/Title cannot be empty.");
      return;
    }

    setSavingAdminId(userId);
    try {
      const updatedAdmin = {
        email: email,
        role: role,
        permissions: permissions
      };

      // 1. Save to admins collection in Firestore
      await setDoc(doc(db, 'admins', userId), updatedAdmin, { merge: true });

      // 2. Reflect on local state immediately
      setAdminsData(prev => ({
        ...prev,
        [userId]: updatedAdmin
      }));

      // 3. Clean up the draft state for this user
      setAdminDrafts(prev => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });

      // 4. Update corresponding cached user session if they are the currently logged in admin user
      if (auth.currentUser?.uid === userId) {
        const currentCache = safeStorage.getItem('ciya_cached_user');
        if (currentCache) {
          try {
            const parsed = JSON.parse(currentCache);
            parsed.permissions = permissions;
            parsed.adminRole = role;
            safeStorage.setItem('ciya_cached_user', JSON.stringify(parsed));
          } catch (e) {}
        }
      }

      showCiyaToast("Admin privileges and configuration updated and saved successfully!");
    } catch (err: any) {
      console.error("Error saving admin config:", err);
      showCiyaToast("Failed to save admin privileges: " + err.message);
    } finally {
      setSavingAdminId(null);
    }
  };

  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchAccessCodes = async () => {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const res = await fetch('/.netlify/functions/access-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'list', idToken }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (data?.codes) setAccessCodes(data.codes);
    } catch (e) {
      console.warn('access codes fetch failed:', e);
    }
  };

  const handlePurgeLegacyCodes = async () => {
    const targets = users.filter(u => (u as any).adminCode);
    if (!targets.length) return;
    setPurgingLegacy(true);
    try {
      // Server-side cleanup: the retired field is removed from every user
      // document by the access-codes function with the service account.
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch('/.netlify/functions/access-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'purge-admincodes', idToken }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) throw new Error(data?.error || `purge failed (${res.status})`);
      setUsers(prev => prev.map(u => {
        const copy: any = { ...u };
        delete copy.adminCode;
        return copy;
      }));
      showCiyaToast(`Removed legacy codes from ${data.removed ?? '?'} of ${data.checked ?? targets.length} student profile(s). The email access codes are untouched.`);
    } catch (e) {
      console.error('legacy code purge failed:', e);
      showCiyaToast('Could not remove the legacy codes. Please try again.');
    } finally {
      setPurgingLegacy(false);
    }
  };

  const fetchUsers = async (targetCohort: string, forceRefresh = false) => {
    const cacheKey = 'ciya_admin_cached_users_list_All';

    // 1. Look for browser local cache first if we are not forcing a refresh
    if (!forceRefresh) {
      const cachedUsersStr = safeStorage.getItem(cacheKey);
      const cachedAdminsStr = safeStorage.getItem('ciya_admin_cached_admins_list');
      const cachedAdminsDataStr = safeStorage.getItem('ciya_admin_cached_admins_data');

      if (cachedUsersStr && cachedAdminsStr && cachedAdminsDataStr) {
        try {
          setUsers(JSON.parse(cachedUsersStr));
          setAdmins(JSON.parse(cachedAdminsStr));
          setAdminsData(JSON.parse(cachedAdminsDataStr));
          fetchAccessCodes();
          
          const coursesData = coursesStore.getCourses();
          setAllCourses(coursesData);
          
          setLoading(false);
          setIsRefreshing(false);
          return; // Perfect! Return instantly using high-speed local cache
        } catch (e) {
          console.warn("Could not parse cached users:", e);
        }
      }
    }

    // 2. Fetch from Firestore (either first load with empty cache, or explicit Sync Live click)
    if (forceRefresh) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      // Fresh Firestore fetch: load all users to ensure legacy users without a cohort are default-grouped correctly in-memory
      const q = query(collection(db, 'users'));
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as UserProfile));
      
      // Sort in memory by createdAt descending to avoid requiring composite indexes on Firestore
      data.sort((a, b) => {
        const getMills = (fieldVal: any) => {
          if (!fieldVal) return 0;
          if (typeof fieldVal.toDate === 'function') {
            return fieldVal.toDate().getTime();
          }
          return new Date(fieldVal).getTime() || 0;
        };
        return getMills(b.createdAt) - getMills(a.createdAt);
      });
      setUsers(data);
      fetchAccessCodes();

      const coursesData = coursesStore.getCourses();
      setAllCourses(coursesData);

      const adminSnapshot = await getDocs(collection(db, 'admins'));
      const adminIds: string[] = [];
      const adminMap: Record<string, { email: string, role?: string, permissions?: string[] }> = {};
      adminSnapshot.docs.forEach(docSnap => {
        adminIds.push(docSnap.id);
        adminMap[docSnap.id] = (docSnap.data() || {}) as any;
      });
      setAdmins(adminIds);
      setAdminsData(adminMap);

      // Save to local cache
      safeStorage.setItem(cacheKey, JSON.stringify(data));
      safeStorage.setItem('ciya_admin_cached_users_time_All', Date.now().toString());
      safeStorage.setItem('ciya_admin_cached_admins_list', JSON.stringify(adminIds));
      safeStorage.setItem('ciya_admin_cached_admins_data', JSON.stringify(adminMap));

      if (forceRefresh) {
        showCiyaToast("🎉 Success! Latest student data and onboarding statistics successfully synchronized with Cloud Firestore.");
      }

    } catch (error: any) {
      handleFirestoreError(error, OperationType.LIST, 'users');
      if (forceRefresh) {
        showCiyaToast(`⚠️ Sync Failed: Could not fetch latest student statistics from Cloud Firestore.\n\nReason: ${error?.message || error || "Connection or permission error"}\n\nOperating on browser local cache instead.`);
      }
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  // Load cohorts config and trigger users fetch on mount
  useEffect(() => {
    const initCohorts = async () => {
      let active = 'Cohort 1';
      let list = ['Cohort 1'];
      let intakeOpen = false;
      try {
        const cohortsSnap = await getDoc(doc(db, 'settings', 'cohorts'));
        if (cohortsSnap.exists()) {
          const cData = cohortsSnap.data();
          active = cData.activeCohort || 'Cohort 1';
          list = cData.cohortsList || ['Cohort 1'];
          intakeOpen = cData.onboardingActive === true;
        } else {
          // Initialize cohorts setting
          await setDoc(doc(db, 'settings', 'cohorts'), {
            activeCohort: 'Cohort 1',
            cohortsList: ['Cohort 1']
          });
        }
      } catch (cohortErr) {
        console.warn("Could not fetch settings/cohorts document:", cohortErr);
      }
      setCohortsConfig({ activeCohort: active, cohortsList: list, onboardingActive: intakeOpen });
      setFilterCohort(active); // Set default selected cohort in UI

      // Fetch auto-approval setting
      try {
        const appSnap = await getDoc(doc(db, 'settings', 'app'));
        if (appSnap.exists()) {
          const appData = appSnap.data();
          setAutoApprovalEnabled(appData?.autoApprovalEnabled === true);
        }
      } catch (appErr) {
        console.warn("Could not fetch settings/app document on mount:", appErr);
      }

      // App-only access enforcement toggle
      try {
        const gateSnap = await getDoc(doc(db, 'settings', 'appAccess'));
        if (gateSnap.exists()) {
          setAppGateEnforced(gateSnap.data()?.enforceAppOnly === true);
        }
      } catch (gateErr) {
        console.warn("Could not fetch settings/appAccess on mount:", gateErr);
      }
      
      // Load all users on mount (uses local storage cache instantly, or falls back to one Firestore query if empty)
      fetchUsers('All', false);
    };

    initCohorts();
  }, []);

  // Keep admin local cache perfectly in-sync with users state updates instantly
  useEffect(() => {
    if (users && users.length > 0) {
      safeStorage.setItem('ciya_admin_cached_users_list_All', JSON.stringify(users));
      safeStorage.setItem('ciya_admin_cached_users_time', Date.now().toString());
    }
  }, [users]);

  const uniqueStates = Array.from(new Set(users.map(u => u.state).filter(Boolean))).sort() as string[];
  const uniqueCourses = useMemo(() => {
    const courseSet = new Set<string>();
    try {
      const allStoreCourses = coursesStore.getCourses();
      allStoreCourses.forEach(c => {
        if (c.title) courseSet.add(c.title);
      });
    } catch {}

    users.forEach(u => {
      if (u.courseType) courseSet.add(u.courseType);
      if (u.pathwaySelection) courseSet.add(u.pathwaySelection);
      if (u.recommendedPath) courseSet.add(u.recommendedPath);
      if (Array.isArray(u.registeredCourses)) {
        u.registeredCourses.forEach((rc: any) => {
          if (typeof rc === 'string' && rc.trim()) courseSet.add(rc);
        });
      }
    });

    return Array.from(courseSet).filter(Boolean).sort();
  }, [users]);

  // Action methods
  const handleApprove = async (userId: string) => {
    setActionLoading(prev => ({ ...prev, [userId]: 'approve' }));
    try {
      await updateDoc(doc(db, 'users', userId), { 
        approvalStatus: 'Approved',
        isDashboardUnlocked: true,
        isActivated: true
      });
      if (rtdb) {
        dbSet(dbRef(rtdb, `users/${userId}`), {
          approvalStatus: 'Approved',
          isDashboardUnlocked: true,
          isActivated: true,
          updatedAt: Date.now()
        }).catch(err => console.warn("RTDB sync failed:", err));
      }
      await triggerSystemSignal('user_signals', userId);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, approvalStatus: 'Approved', isDashboardUnlocked: true, isActivated: true } : u));
    } catch (error) {
      console.error("Error approving user application:", error);
    } finally {
      setActionLoading(prev => ({ ...prev, [userId]: null }));
    }
  };

  const handleDisapprove = async (userId: string) => {
    setActionLoading(prev => ({ ...prev, [userId]: 'disapprove' }));
    try {
      await updateDoc(doc(db, 'users', userId), { 
        approvalStatus: 'Disapproved',
        isDashboardUnlocked: false
      });
      if (rtdb) {
        dbSet(dbRef(rtdb, `users/${userId}`), {
          approvalStatus: 'Disapproved',
          isDashboardUnlocked: false,
          updatedAt: Date.now()
        }).catch(err => console.warn("RTDB sync failed:", err));
      }
      await triggerSystemSignal('user_signals', userId);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, approvalStatus: 'Disapproved', isDashboardUnlocked: false } : u));
    } catch (error) {
      console.error("Error disapproving user application:", error);
    } finally {
      setActionLoading(prev => ({ ...prev, [userId]: null }));
    }
  };

  const handleToggleDashboardUnlock = async (userId: string, currentUnlocked: boolean) => {
    try {
      const newStatus = !currentUnlocked;
      await updateDoc(doc(db, 'users', userId), { isDashboardUnlocked: newStatus });
      if (rtdb) {
        dbSet(dbRef(rtdb, `users/${userId}/isDashboardUnlocked`), newStatus)
          .catch(err => console.warn("RTDB sync failed:", err));
      }
      await triggerSystemSignal('user_signals', userId);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, isDashboardUnlocked: newStatus } : u));
    } catch (error) {
      console.error("Error toggling dashboard lock state:", error);
    }
  };

  const performDelete = async (userId: string) => {
    setActionLoading(prev => ({ ...prev, [userId]: 'delete' }));
    try {
      const userToDelete = users.find(u => u.id === userId);
      if (userToDelete) {
        await rejectSubmissionMedia(userToDelete);
      }
      // Server-side cleanup: assignments, notifications, access codes,
      // leaderboard/presence records and the auth account itself.
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch('/.netlify/functions/student-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: userId, idToken }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) throw new Error(data?.error || `cleanup failed (${res.status})`);
      await deleteDoc(doc(db, 'users', userId));
      setUsers(prev => prev.filter(u => u.id !== userId));
      if (detailUserId === userId) setDetailUserId(null);
    } catch (error) {
      console.error("Error deleting user application:", error);
      showCiyaToast(`Could not fully delete this student. Nothing was removed.\n\n${(error as any)?.message || 'Unknown error'}`);
    } finally {
      setActionLoading(prev => ({ ...prev, [userId]: null }));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const bulkRun = async (op: 'approve' | 'disapprove' | 'delete') => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    setBulkOp(op);
    setBulkBusy(true);
    for (const id of ids) {
      if (op === 'approve') await handleApprove(id);
      else if (op === 'disapprove') await handleDisapprove(id);
      else await performDelete(id);
    }
    setBulkBusy(false);
    setBulkOp(null);
    setSelectedIds(new Set());
  };

  const getUserRegisteredCourses = (u: any) => {
    if (!allCourses || allCourses.length === 0) return [];
    return allCourses.filter(course => {
      if (course.isCloned || course.durationMode === 'express') return false;
      
      // Check progress
      if (u.progress && u.progress[course.id]) {
        return true;
      }
      
      // Or if they have progress for its cloned express version
      const expressClone = allCourses.find(c => c.clonedFromId === course.id && c.isCloned && c.durationMode === 'express');
      if (expressClone && u.progress && (u.progress[expressClone.id] || u.progress[course.id]?.durationMode === 'express')) {
        return true;
      }

      // Fuzzy matching
      const courseTitle = (course.title || '').toLowerCase();
      const courseSkillPath = (course.skillPath || '').toLowerCase();
      const courseCategory = (course.category || '').toLowerCase();

      const recPath = (u.recommendedPath || '').toLowerCase();
      const courseType = (u.courseType || '').toLowerCase();
      const pathwaySel = (u.pathwaySelection || '').toLowerCase();

      // Portfolio Path
      const isCoursePortfolio = courseTitle.includes('portfolio') || courseSkillPath.includes('portfolio') || courseCategory.includes('portfolio');
      const isProfilePortfolio = recPath.includes('portfolio') || courseType.includes('portfolio') || pathwaySel.includes('portfolio');
      if (isCoursePortfolio && isProfilePortfolio) {
        return true;
      }

      // Landing Page Path
      const isCourseLanding = courseTitle.includes('landing') || courseSkillPath.includes('landing') || courseCategory.includes('landing') || courseTitle.includes('conversion');
      const isProfileLanding = recPath.includes('landing') || courseType.includes('landing') || pathwaySel.includes('landing') || recPath.includes('conversion') || recPath.includes('funnel') || pathwaySel.includes('funnel');
      if (isCourseLanding && isProfileLanding) {
        return true;
      }

      // E-Commerce Path
      const isCourseEcommerce = courseTitle.includes('e-commerce') || courseTitle.includes('ecommerce') || courseSkillPath.includes('e-commerce') || courseSkillPath.includes('ecommerce') || courseTitle.includes('store') || courseCategory.includes('e-commerce') || courseCategory.includes('ecommerce');
      const isProfileEcommerce = recPath.includes('e-commerce') || recPath.includes('ecommerce') || courseType.includes('e-commerce') || courseType.includes('ecommerce') || pathwaySel.includes('e-commerce') || pathwaySel.includes('ecommerce') || recPath.includes('store') || pathwaySel.includes('store');
      if (isCourseEcommerce && isProfileEcommerce) {
        return true;
      }

      // Fallback: Direct exact or fuzzy match
      const courseTitleClean = courseTitle.trim();
      const profileRecommendedPathClean = recPath.trim();

      if (profileRecommendedPathClean && (
        courseTitleClean === profileRecommendedPathClean ||
        courseTitleClean.includes(profileRecommendedPathClean) ||
        profileRecommendedPathClean.includes(courseTitleClean)
      )) {
        return true;
      }

      return false;
    });
  };

  const handleToggleDayUnlock = async (userId: string, courseId: string, dayIndex: number, currentUnlocked: boolean) => {
    try {
      const userDoc = users.find(usr => usr.id === userId);
      if (!userDoc) return;

      const currentManualUnlock = (userDoc.manualDayUnlock && typeof userDoc.manualDayUnlock === 'object') ? userDoc.manualDayUnlock : {};
      const courseUnlock = (currentManualUnlock[courseId] && typeof currentManualUnlock[courseId] === 'object') ? currentManualUnlock[courseId] : {};
      const nextStatus = !currentUnlocked;

      const updatedCourseUnlock = {
        ...courseUnlock,
        [dayIndex]: nextStatus
      };

      const updatedManualUnlock = {
        ...currentManualUnlock,
        [courseId]: updatedCourseUnlock
      };

      // Update Firestore
      await updateDoc(doc(db, 'users', userId), {
        [`manualDayUnlock.${courseId}.${dayIndex}`]: nextStatus,
        updatedAt: serverTimestamp()
      });

      if (rtdb) {
        dbSet(dbRef(rtdb, `users/${userId}/manualDayUnlock/${courseId}/${dayIndex}`), nextStatus)
          .catch(err => console.warn("RTDB sync failed:", err));
      }

      await triggerSystemSignal('user_signals', userId);

      // Update state
      setUsers(prev => prev.map(usr => usr.id === userId ? {
        ...usr,
        manualDayUnlock: updatedManualUnlock
      } : usr));

    } catch (err) {
      console.error("Error toggling day unlock status:", err);
      showCiyaToast("Failed to update day unlock. Please try again.");
    }
  };

  const checkIsCourseCompleted = (u: any, course: any): boolean => {
    if (!u || !course) return false;
    
    // Check if overridden complete by admin
    if (Array.isArray(u.completedCoursesOverride) && u.completedCoursesOverride.includes(course.id || '')) {
      return true;
    }

    const progressStore = u.progress?.[course.id || ''] || { watched: [], checkPassed: [], submissions: {}, quizScores: {} };
    if (progressStore.completedAt) {
      return true;
    }

    const completedKeys: string[] = progressStore.watched || [];
    const totalVideos = course.days?.reduce((sum: number, d: any) => sum + (d.videos?.length || 0), 0) || 0;
    const progressRatio = totalVideos > 0 ? Math.round((completedKeys.length / totalVideos) * 100) : 0;
    if (progressRatio === 100 && totalVideos > 0) {
      return true;
    }

    let passedAllQuizzes = true;
    let hasQuizzes = false;
    const cScores = progressStore.quizScores || {};
    const checkPassedKeys: string[] = progressStore.checkPassed || [];

    (course.days || []).forEach((day: any, di: number) => {
      (day.videos || []).forEach((v: any, vi: number) => {
        const hasQuiz = v.checkType && v.checkType !== 'none' && v.check;
        if (hasQuiz) {
          hasQuizzes = true;
          const checkKey = `${di}-${vi}`;
          const isPassed = checkPassedKeys.includes(checkKey) || !!(cScores[checkKey] && cScores[checkKey].passed);
          if (!isPassed) {
            passedAllQuizzes = false;
          }
        }
      });
    });

    if (hasQuizzes && passedAllQuizzes) {
      return true;
    }

    return false;
  };

  const handleSwitchCourse = async (userId: string, targetCourseId: string, clearProgress: boolean) => {
    try {
      const targetCourse = allCourses.find(c => c.id === targetCourseId);
      if (!targetCourse) {
        showCiyaToast("Selected course not found.");
        return;
      }

      const userDoc = users.find(u => u.id === userId);
      if (!userDoc) return;

      const updatedFields: Record<string, any> = {
        recommendedPath: targetCourse.title,
        courseType: targetCourse.title,
        pathwaySelection: targetCourse.title,
        updatedAt: serverTimestamp()
      };

      // Maintain progress only for completed courses, removing any other non-completed course progress
      const nextProgress: Record<string, any> = {};
      const existingProgress = userDoc.progress || {};
      
      Object.keys(existingProgress).forEach(courseId => {
        const course = allCourses.find(c => c.id === courseId);
        if (course) {
          if (checkIsCourseCompleted(userDoc, course)) {
            nextProgress[courseId] = existingProgress[courseId];
          }
        }
      });

      // Assign progress for target course
      nextProgress[targetCourseId] = clearProgress 
        ? { watched: [], checkPassed: [], submissions: {}, quizScores: {} }
        : (existingProgress[targetCourseId] || { watched: [], checkPassed: [], submissions: {}, quizScores: {} });

      updatedFields.progress = nextProgress;

      // Update Firestore
      await updateDoc(doc(db, 'users', userId), updatedFields);

      // Update RTDB for instant synchronizations if active
      if (rtdb) {
        dbSet(dbRef(rtdb, `users/${userId}/recommendedPath`), targetCourse.title).catch(() => {});
        dbSet(dbRef(rtdb, `users/${userId}/courseType`), targetCourse.title).catch(() => {});
        dbSet(dbRef(rtdb, `users/${userId}/pathwaySelection`), targetCourse.title).catch(() => {});
        dbSet(dbRef(rtdb, `users/${userId}/progress`), nextProgress).catch(() => {});
      }

      // Signal update for student
      await triggerSystemSignal('user_signals', userId);

      // Update local state in the admin dashboard so it reflects immediately
      setUsers(prev => prev.map(u => u.id === userId ? {
        ...u,
        recommendedPath: targetCourse.title,
        courseType: targetCourse.title,
        pathwaySelection: targetCourse.title,
        progress: nextProgress
      } : u));

      showCiyaToast(`Successfully switched student's course path to "${targetCourse.title}" immediately! 🎉`);

    } catch (err: any) {
      console.error("Error switching student course path:", err);
      showCiyaToast("Failed to switch course path: " + err.message);
    }
  };

  // Dynamically compute all unique cohorts configured in settings to prevent user-generated messy inputs from polluting dropdown filters
  const allAvailableCohorts = useMemo(() => {
    const fromSettings = cohortsConfig.cohortsList && cohortsConfig.cohortsList.length > 0
      ? cohortsConfig.cohortsList
      : ['Cohort 1', 'Cohort 2'];
    return [...fromSettings].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [cohortsConfig.cohortsList]);

  // Which course tier a student belongs to: paid requests and registered paid
  // courses place a student under Advanced or Masterclass; everyone else is a
  // Beginner registration.
  const courseTierMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of allCourses as any[]) {
      const t = String(c.tier || c.level || '').toLowerCase();
      const tier = /masterclass/.test(t) ? 'masterclass' : /advanced/.test(t) ? 'advanced' : 'beginner';
      if (c?.id) map[String(c.id)] = tier;
      if (c?.title) map[String(c.title).trim().toLowerCase()] = tier;
    }
    return map;
  }, [allCourses]);

  const tierOfKey = (key: any) => courseTierMap[String(key ?? '')] || courseTierMap[String(key ?? '').trim().toLowerCase()];

  // All courses of the selected tier, listed under the Advanced / Masterclass
  // toggle so each course's students can be viewed on their own.
  const tierCourses = useMemo(() => {
    if (tierFilter === 'beginner') return [] as any[];
    return (allCourses as any[]).filter((c: any) => {
      const t = tierOfKey(c?.id) || tierOfKey(String(c?.title || '').trim().toLowerCase());
      return t === tierFilter;
    });
  }, [allCourses, tierFilter, courseTierMap]);

  const tieredUsers = useMemo(() => {
    return users.filter((u: any) => {
      const paidReqId = u.paidCourseRequestedCourseId || u.paidCourseRequest?.courseId;
      if (paidReqId) {
        const t = tierOfKey(paidReqId);
        if (t && t !== 'beginner') return t === tierFilter;
      }
      const regs: string[] = Array.isArray(u.registeredCourses) ? u.registeredCourses : [];
      let tier = '';
      for (const id of regs) {
        const t = tierOfKey(id);
        if (t === 'advanced' || t === 'masterclass') { tier = t; break; }
      }
      // Students who entered a paid course with a passcode carry it in progress.
      if (!tier && u.progress && typeof u.progress === 'object') {
        for (const k of Object.keys(u.progress)) {
          const t = tierOfKey(k);
          if (t === 'advanced' || t === 'masterclass') { tier = t; break; }
        }
      }
      if (!tier && u.advancedAllAccess) tier = 'advanced';
      return (tier || 'beginner') === tierFilter;
    });
  }, [users, tierFilter, courseTierMap]);

  const cohortFilteredUsers = useMemo(() => {
    // Advanced / Masterclass views show their own students only, with no cohort
    // machinery; an optional per-course selection narrows to one course's roster.
    if (tierFilter !== 'beginner') {
      if (!filterTierCourse) return tieredUsers;
      const sel = tierCourses.find((c: any) => String(c.id) === filterTierCourse);
      const keys = new Set<string>([String(filterTierCourse).toLowerCase().trim()]);
      if (sel) {
        keys.add(String(sel.id).toLowerCase().trim());
        keys.add(String(sel.title || '').trim().toLowerCase());
      }
      return tieredUsers.filter((u: any) => {
        const regs: string[] = Array.isArray(u.registeredCourses) ? u.registeredCourses : [];
        const paidReqId = String(u.paidCourseRequestedCourseId || u.paidCourseRequest?.courseId || '');
        const progressKeys: string[] = (u.progress && typeof u.progress === 'object') ? Object.keys(u.progress) : [];
        return [...regs, ...progressKeys, paidReqId].some((k) => keys.has(String(k).toLowerCase().trim()));
      });
    }
    return tieredUsers.filter(u => {
      const uCohort = u.cohort || '';
      
      let matchesCohort = false;
      if (filterCohort === 'All') {
        matchesCohort = true;
      } else if (uCohort === filterCohort) {
        matchesCohort = true;
      } else if (
        (filterCohort.toLowerCase().replace(/\s+/g, '') === 'cohort2' && uCohort.toLowerCase().replace(/\s+/g, '').includes('cohort2')) ||
        (uCohort.toLowerCase().replace(/\s+/g, '') === 'cohort2' && filterCohort.toLowerCase().replace(/\s+/g, '').includes('cohort2'))
      ) {
        matchesCohort = true;
      }
      
      return matchesCohort;
    });
  }, [tieredUsers, filterCohort, tierFilter, filterTierCourse, tierCourses]);

  const filteredUsers = useMemo(() => {
    let result = cohortFilteredUsers.filter(u => {
      const term = searchTerm.toLowerCase();
      const matchesSearch = (
        (u.fullName?.toLowerCase() || '').includes(term) ||
        (u.email?.toLowerCase() || '').includes(term) ||
        (u.whatsapp?.toLowerCase() || '').includes(term) ||
        (u.state?.toLowerCase() || '').includes(term) ||
        (u.recommendedPath?.toLowerCase() || '').includes(term) ||
        (u.courseType?.toLowerCase() || '').includes(term) ||
        (u.ageRange?.toLowerCase() || '').includes(term) ||
        (u.educationLevel?.toLowerCase() || '').includes(term) ||
        (u.learningTool?.toLowerCase() || '').includes(term) ||
        (u.pathwaySelection?.toLowerCase() || '').includes(term) ||
        (u.pathwayReason?.toLowerCase() || '').includes(term) ||
        (u.pathwayExperience?.toLowerCase() || '').includes(term)
      );

      const matchesState = filterState ? u.state === filterState : true;
      const matchesCourse = filterCourse ? (
        u.courseType === filterCourse || 
        u.pathwaySelection === filterCourse ||
        u.recommendedPath === filterCourse ||
        (Array.isArray(u.registeredCourses) && (
          u.registeredCourses.includes(filterCourse) || 
          u.registeredCourses.some((rc: any) => typeof rc === 'string' && rc.toLowerCase() === filterCourse.toLowerCase())
        )) ||
        (u.progress && (
          u.progress[filterCourse] || 
          Object.keys(u.progress).some(k => k.toLowerCase() === filterCourse.toLowerCase())
        ))
      ) : true;
      const matchesStatus = filterStatus === 'activated' ? u.isActivated : filterStatus === 'pending' ? !u.isActivated : true;
      const matchesGender = filterGender ? (u.gender?.toLowerCase() === filterGender.toLowerCase()) : true;
      
      const matchesAgeRange = filterAgeRange ? u.ageRange === filterAgeRange : true;
      const matchesEducationLevel = filterEducationLevel ? u.educationLevel === filterEducationLevel : true;
      const matchesLearningTool = filterLearningTool ? u.learningTool === filterLearningTool : true;

      const appStatus = u.approvalStatus || 'Pending';
      const matchesApproval = filterApproval ? (
        filterApproval === 'pending' ? appStatus === 'Pending' :
        filterApproval === 'approved' ? appStatus === 'Approved' :
        filterApproval === 'disapproved' ? appStatus === 'Disapproved' : true
      ) : true;

      let matchesDateRange = true;
      const timestamp = getFirestoreTime(u.createdAt);
      if (timestamp > 0) {
        // Formulate local YYYY-MM-DD string for comparison
        const itemDate = new Date(timestamp);
        const yyyy = itemDate.getFullYear();
        const mm = String(itemDate.getMonth() + 1).padStart(2, '0');
        const dd = String(itemDate.getDate()).padStart(2, '0');
        const itemDateStr = `${yyyy}-${mm}-${dd}`;

        if (filterStartDate && itemDateStr < filterStartDate) {
          matchesDateRange = false;
        }
        if (filterEndDate && itemDateStr > filterEndDate) {
          matchesDateRange = false;
        }
      } else {
        if (filterStartDate || filterEndDate) {
          matchesDateRange = false;
        }
      }

      return matchesSearch && matchesState && matchesCourse && matchesStatus && matchesApproval && matchesGender && matchesDateRange && matchesAgeRange && matchesEducationLevel && matchesLearningTool;
    });

    result.sort((a, b) => {
      const dateA = getFirestoreTime(a.createdAt);
      const dateB = getFirestoreTime(b.createdAt);
      return sortDate === 'asc' ? dateA - dateB : dateB - dateA;
    });

    return result;
  }, [cohortFilteredUsers, searchTerm, filterState, filterCourse, filterStatus, filterApproval, filterGender, sortDate, filterStartDate, filterEndDate, filterAgeRange, filterEducationLevel, filterLearningTool]);

  const allVisibleSelected = filteredUsers.length > 0 && filteredUsers.every((u: any) => selectedIds.has(u.id));

  const toggleSelectAll = () => {
    setSelectedIds(allVisibleSelected ? new Set() : new Set(filteredUsers.map((u: any) => u.id)));
  };

  const renderUserDetailsBody = (u: any) => {
    // A student who never took a beginner course sees strictly their signup
    // answers and paid-course details: no beginner sections, no dash rows.
    const hasBeginnerHistory = (() => {
      const regs: string[] = Array.isArray(u.registeredCourses) ? u.registeredCourses : [];
      for (const id of regs) { const t = tierOfKey(id); if (t === 'beginner') return true; }
      if (u.progress && typeof u.progress === 'object') {
        for (const k of Object.keys(u.progress)) { const t = tierOfKey(k); if (t === 'beginner') return true; }
      }
      return false;
    })();
    const paidOnly = !hasBeginnerHistory;
    const row = (label: string, value: React.ReactNode) => {
      if (paidOnly && (value === null || value === undefined || value === '')) return null;
      return (
        <div key={label} className="flex items-start justify-between gap-3 py-1.5">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide shrink-0">{label}</span>
          <span className="text-xs font-bold text-slate-800 text-right break-words">{value || '-'}</span>
        </div>
      );
    };
    const section = (title: string, children: React.ReactNode) => (
      <div key={title} className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">{title}</div>
        {children}
      </div>
    );
    const statusChip = u.approvalStatus === 'Approved' ? (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 shrink-0">Approved</span>
    ) : u.approvalStatus === 'Disapproved' ? (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 shrink-0">Disapproved</span>
    ) : (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 shrink-0">Pending</span>
    );
    return (
      <div className="space-y-4">
        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-black text-slate-900 text-sm truncate">{u.fullName || u.displayName || 'Student'}</div>
            <div className="text-xs text-slate-500 font-semibold truncate">{u.email || '-'}</div>
          </div>
          {statusChip}
        </div>

        {u.paidCourseRequest && section('Paid course payment', (
          <div className="space-y-3">
            <div className="divide-y divide-slate-100">
              {row('Course', u.paidCourseRequest.courseTitle || u.paidCourseRequestedCourseId)}
              {row('Amount', u.paidCourseRequest.amount ? `\u20a6${Number(u.paidCourseRequest.amount).toLocaleString()}` : null)}
              {row('Submitted', u.paidCourseRequestDate ? formatFirestoreDateTime(u.paidCourseRequestDate) : null)}
              {row('Status', (() => {
                const st = u.paidCourseRequestStatus || u.paidCourseRequest.status;
                return <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${st === 'Approved' ? 'bg-emerald-100 text-emerald-800' : st === 'Rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{st || 'Pending'}</span>;
              })())}
            </div>
            {u.paidCourseRequest.screenshotUrl && (
              <a href={u.paidCourseRequest.screenshotUrl} target="_blank" rel="noreferrer" className="block group">
                <img src={u.paidCourseRequest.screenshotUrl} alt="Payment screenshot" className="w-full max-h-64 object-contain rounded-lg border border-slate-200 bg-slate-50" />
                <span className="text-[10px] text-indigo-600 font-black underline mt-1 inline-block">Open full screenshot</span>
              </a>
            )}
            {(u.paidCourseRequestStatus || u.paidCourseRequest.status) === 'PendingApproval' ? (
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    const courseId = u.paidCourseRequestedCourseId || u.paidCourseRequest.courseId;
                    const patch = { 'paidCourseRequest.status': 'Approved', paidCourseRequestStatus: 'Approved', paidCourseRequestApprovedAt: serverTimestamp(), registeredCourses: arrayUnion(courseId), approvalStatus: 'Approved', isDashboardUnlocked: true, isActivated: true };
                    try {
                      await updateDoc(doc(db, 'users', u.id), patch);
      try { fetchUsers('All', true); } catch {}
                    } catch (e) { console.error('approve paid course failed:', e); }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                >
                  Approve &amp; Unlock Course
                </button>
                <button
                  onClick={async () => {
                    const patch = { 'paidCourseRequest.status': 'Rejected', paidCourseRequestStatus: 'Rejected', paidCourseRequestReviewedAt: serverTimestamp() };
                    try {
                      await updateDoc(doc(db, 'users', u.id), patch);
      try { fetchUsers('All', true); } catch {}
                    } catch (e) { console.error('reject paid course failed:', e); }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-black cursor-pointer"
                >
                  Reject
                </button>
              </div>
            ) : (
              <p className={`text-xs font-bold ${(u.paidCourseRequestStatus || u.paidCourseRequest.status) === 'Approved' ? 'text-emerald-700' : 'text-rose-700'}`}>
                {(u.paidCourseRequestStatus || u.paidCourseRequest.status) === 'Approved' ? 'Approved. The course is unlocked for this student.' : 'Rejected. The student was not unlocked.'}
              </p>
            )}
          </div>
        ))}

        {section('Profile & Account', (
          <>
            <div className="divide-y divide-slate-100">
              {row('Email', u.email)}
              {row('WhatsApp / Phone', u.whatsapp || u.phone)}
              {row('Gender', u.gender)}
              {row('State', u.state)}
              {row('Experience level', u.experience)}
              {row('Commitment availability', u.availability)}
              {row('Joined', u.createdAt ? formatFirestoreDateTime(u.createdAt) : null)}
              {row('CIYA access code', (() => {
                const codeInfo = detailAccessCode && detailAccessCode.uid === u.id ? detailAccessCode : null;
                return codeInfo?.ciyaCode
                  ? <span className="font-mono">{codeInfo.ciyaCode}{codeInfo.usedForCourseId ? ' · used for first course' : ' · not used yet'}</span>
                  : 'Not issued yet';
              })())}
            </div>
            {!paidOnly && (<div className="mt-3">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Cohort placement</div>
              <CustomDropdown
                                      value={u.cohort || 'Cohort 1'}
                                      onChange={async (val) => {
                                        const targetCohort = val;
                                        try {
                                          await updateDoc(doc(db, 'users', u.id), {
                                            cohort: targetCohort,
                                            updatedAt: serverTimestamp()
                                          });
                                          await triggerSystemSignal('user_signals', u.id);
                                          setUsers(prev => prev.map(usr => usr.id === u.id ? { ...usr, cohort: targetCohort } : usr));
                                          showCiyaToast(`Moved student to ${targetCohort} successfully!`);
                                        } catch (err) {
                                          console.error("Error moving student cohort:", err);
                                          showCiyaToast("Failed to update cohort. Please try again.");
                                        }
                                      }}
                                      options={allAvailableCohorts.map(cohort => ({
                                        label: cohort,
                                        value: cohort
                                      }))}
                                      className="w-full"
                                      theme="light"
                                    />
            </div>)}
            <div className="mt-3 flex items-center justify-between text-xs pt-2 border-t border-slate-100">
              <span className="text-slate-500 font-semibold">Role:</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                u.email?.toLowerCase() === 'developermike5@gmail.com'
                  ? 'bg-purple-100 text-purple-800'
                  : admins.includes(u.id)
                    ? 'bg-indigo-100 text-indigo-800'
                    : 'bg-slate-100 text-slate-700'
              }`}>
                {u.email?.toLowerCase() === 'developermike5@gmail.com'
                  ? 'Super Admin 👑'
                  : admins.includes(u.id)
                    ? `${adminsData[u.id]?.role || 'CIYA Admin'} 💻`
                    : 'Student 🎓'}
              </span>
            </div>
          </>
        ))}

        {section('Application Answers', (
          <>
            <div className="divide-y divide-slate-100">
              {row('What are you building CIY Academy for?', u.intent)}
              {row('Primary learning goal', u.goal)}
              {row('Knowledge / tools background', u.pathwayExperience || u.experience)}
              {row('Reason for choosing this pathway', u.pathwayReason)}
              {row('System suggested path', u.recommendedPath)}
              {row('Choice selections', u.courseType ? `${u.courseType}${u.pathwaySelection ? ` (${u.pathwaySelection})` : ''}` : null)}
            </div>
            {Array.isArray(u.registeredCourses) && u.registeredCourses.length > 0 && (
              <div className="mt-3">
                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Registered courses</div>
                <div className="flex flex-wrap gap-1.5">
                  {u.registeredCourses.filter((rc: string) => rc && rc.trim()).map((rc: string, idx: number) => {
                    const lower = rc.trim().toLowerCase();
                    const matched = allCourses.find(c => (c.id && String(c.id).toLowerCase() === lower) || (c.title && String(c.title).toLowerCase() === lower));
                    const title = matched?.title || rc;
                    const isAdv = matched
                      ? (matched.tier === 'advanced' || matched.tier === 'masterclass' || matched.level === 'Advanced' || matched.level === 'Masterclass')
                      : (lower.includes('adv') || lower.includes('masterclass'));
                    return (
                      <span key={idx} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black uppercase ${isAdv ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-100'}`}>
                        {isAdv ? '⚡' : '📘'} {title}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ))}

        {section('Access & Admin Controls', (
          <>
            <div className="mb-3">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">🔑 Course Access Code</div>
              <div className="flex gap-2 items-center text-xs flex-wrap">
                <span className="bg-amber-50 text-amber-800 border border-amber-200/60 rounded px-2.5 py-1 font-mono font-black text-slate-900 select-all shadow-sm">
                  {accessCodes[u.id] || 'Not issued yet'}
                </span>
                {accessCodes[u.id] && (
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(accessCodes[u.id]);
                      showCiyaToast(`Copied access code: ${accessCodes[u.id]}`);
                    }}
                    className="text-[10px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 rounded transition-colors cursor-pointer"
                  >
                    Copy
                  </button>
                )}
              </div>
                          </div>

            <div className="flex items-center justify-between text-xs py-2 border-t border-slate-100">
              <span className="text-slate-500 font-semibold">Dashboard access:</span>
              <button
                onClick={() => handleToggleDashboardUnlock(u.id, u.isDashboardUnlocked === true)}
                className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                  u.isDashboardUnlocked ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {u.isDashboardUnlocked ? '🔓 Access Active (Lock)' : '🔒 Locked (Unlock)'}
              </button>
            </div>

            {isSuperAdmin && u.email?.toLowerCase() !== 'developermike5@gmail.com' && (
              <div className="py-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-semibold">Admin access:</span>
                  <button
                    onClick={() => handleToggleAdminStatus(u)}
                    className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                      admins.includes(u.id) ? 'bg-rose-100 text-rose-800 hover:bg-rose-200' : 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200'
                    }`}
                  >
                    {admins.includes(u.id) ? '🔒 Revoke Admin Power' : '🔑 Upgrade to Admin'}
                  </button>
                </div>
                {admins.includes(u.id) && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between items-center">
                        <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Custom Admin Role/Title</label>
                        {adminDrafts[u.id] !== undefined && (
                          <span className="text-[9px] font-black text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                            UNSAVED EDITS ⚠️
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        className="bg-white border border-slate-300 rounded-md px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-teal-500 w-full"
                        placeholder="e.g. CIYA Admin, Content Editor"
                        value={getAdminRoleValue(u.id)}
                        onChange={(e) => handleDraftRoleChange(u.id, e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block">Grant Specific Powers</span>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs text-slate-700 select-none">
                        <input
                          type="checkbox"
                          checked={getAdminPermissionsValue(u.id).includes('manage_courses')}
                          onChange={() => handleDraftTogglePermission(u.id, 'manage_courses')}
                          className="accent-indigo-600 rounded bg-white w-3.5 h-3.5"
                        />
                        Course Management
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs text-slate-700 select-none">
                        <input
                          type="checkbox"
                          checked={getAdminPermissionsValue(u.id).includes('manage_students')}
                          onChange={() => handleDraftTogglePermission(u.id, 'manage_students')}
                          className="accent-indigo-600 rounded bg-white w-3.5 h-3.5"
                        />
                        Student & Stats Management
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer text-xs text-slate-700 select-none">
                        <input
                          type="checkbox"
                          checked={getAdminPermissionsValue(u.id).includes('manage_branding')}
                          onChange={() => handleDraftTogglePermission(u.id, 'manage_branding')}
                          className="accent-indigo-600 rounded bg-white w-3.5 h-3.5"
                        />
                        Branding & Logo Management
                      </label>
                    </div>
                    <div className="pt-2 border-t border-slate-200 flex justify-end">
                      <button
                        type="button"
                        disabled={savingAdminId === u.id}
                        onClick={() => handleSaveAdminPrivileges(u.id, u.email)}
                        className={`px-3 py-1.5 rounded-md text-xs font-black transition-all flex items-center gap-1 cursor-pointer ${
                          adminDrafts[u.id] !== undefined ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                        }`}
                      >
                        {savingAdminId === u.id ? 'Saving...' : adminDrafts[u.id] !== undefined ? '💾 Save Privileges' : '✓ Privileges Synced'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="py-2 border-t border-slate-100">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">🏷️ Year badge</div>
              <div className="flex items-center justify-between gap-2 text-xs">
                {(() => {
                  const expMs = badgeExpiryMs(u);
                  const badgeActive = u.hasYearBadge && expMs > 0 && Date.now() <= expMs;
                  const badgeExpired = u.hasYearBadge && (expMs === 0 || Date.now() > expMs);
                  return (
                    <span className={`text-xs font-black ${badgeActive ? 'text-amber-700' : badgeExpired ? 'text-rose-600' : 'text-slate-400'}`}>
                      {badgeActive
                        ? `Badge Active (until ${new Date(expMs).toLocaleDateString()})`
                        : badgeExpired
                          ? `Badge Expired${expMs > 0 ? ` (on ${new Date(expMs).toLocaleDateString()})` : ''}`
                          : 'No Badge Active'}
                    </span>
                  );
                })()}
                <button
                                        type="button"
                                        onClick={async () => {
                                          const nextVal = !u.hasYearBadge;
                                          try {
                                            const updateData: any = {
                                              hasYearBadge: nextVal,
                                              updatedAt: serverTimestamp()
                                            };

                                            if (nextVal) {
                                              const year = new Date().getFullYear();
                                              const randNum = Math.floor(1000 + Math.random() * 9000);
                                              const membershipId = u.membershipId || `CIYA-PRO-${year}-${randNum}`;
                                              const startDate = Date.now();
                                              const expiryDate = startDate + 30 * 24 * 60 * 60 * 1000;

                                              updateData.badgePaymentRequestStatus = 'Approved';
                                              updateData.badgePurchaseDate = startDate;
                                              updateData.badgeExpiryDate = expiryDate;
                                              updateData.membershipId = membershipId;

                                              // Send Notification
                                              await addDoc(collection(db, 'notifications'), {
                                                userId: u.id,
                                                title: 'Upgraded to CIYA Student Pro! 🎖️🚀',
                                                message: `Congratulations! Your payment has been approved and confirmed by the Academy Admin. You have been officially upgraded to "CIYA Student Pro" and are now a member of the elite CIYA ecosystem!

Your exclusive benefits include:
• 🏷️ Verified CIYA Badge: Displayed on your profile page.
• 📁 Profile Photo Upload: Customize your badge with a professional photo before download.
• 🚀 30-Day Ecosystem Membership: Valid from ${new Date(startDate).toLocaleDateString()} to ${new Date(expiryDate).toLocaleDateString()}.
• 🎓 Advanced Syllabus Access: Access to specialized courses, assignments, and practical training templates.
• 💻 Netlify Verified Link: Host and showcase your projects with premium support.

Please go to your profile now to see your "CIYA badge" reflected, upload your photo, and download your high-resolution badge PNG to celebrate your status!`,
                                                type: 'badge_upgrade',
                                                isRead: false,
                                                triggeredBy: 'Academy Admin Office',
                                                createdAt: serverTimestamp()
                                              });
                                              sendPushRequest(u.id, 'Upgraded to CIYA Student Pro! 🎖️', 'Your payment has been approved and confirmed by the Academy Admin. Your CIYA Student Pro badge and Advanced syllabus access are now active!', '/dashboard?view=profile').catch(() => {});
                                            }

                                            await updateDoc(doc(db, 'users', u.id), updateData);
                                            await triggerSystemSignal('user_signals', u.id);
                                            setUsers(prev => prev.map(usr => usr.id === u.id ? { ...usr, hasYearBadge: nextVal, membershipId: nextVal ? updateData.membershipId : usr.membershipId } : usr));
                                            showCiyaToast(`Year badge ${nextVal ? 'granted' : 'revoked'} successfully!`);
                                          } catch (err) {
                                            console.error(err);
                                            showCiyaToast("Failed to update Year Badge status.");
                                          }
                                        }}
                                        className={`px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all border-0 cursor-pointer ${
                                          u.hasYearBadge 
                                            ? 'bg-amber-150 text-amber-900 hover:bg-amber-200' 
                                            : 'bg-slate-200 hover:bg-slate-300 text-slate-750'
                                        }`}
                                      >
                                        {u.hasYearBadge ? 'Revoke Badge' : 'Grant Badge'}
                                      </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">🎓 Course completion override</div>
              {allCourses.length === 0 ? (
                <p className="text-slate-400 text-xs italic">No courses in the system yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {allCourses.map(course => {
                    const isCompleted = (Array.isArray(u.completedCoursesOverride) && u.completedCoursesOverride.includes(course.id || '')) || false;
                    return (
                      <div key={course.id} className="flex items-center justify-between bg-slate-50/50 p-2 rounded-xl border border-slate-200 text-xs">
                        <span className="font-extrabold text-slate-800 truncate pr-2" title={course.title}>{course.title}</span>
                        <button
                                                type="button"
                                                onClick={async () => {
                                                  try {
                                                    const currentCompleted = Array.isArray(u.completedCoursesOverride) ? u.completedCoursesOverride : [];
                                                    let nextCompleted: string[];
                                                    if (isCompleted) {
                                                      nextCompleted = currentCompleted.filter(id => id !== course.id);
                                                    } else {
                                                      nextCompleted = [...currentCompleted, course.id || ''];
                                                    }
                                                    await updateDoc(doc(db, 'users', u.id), {
                                                      completedCoursesOverride: nextCompleted,
                                                      updatedAt: serverTimestamp()
                                                    });
                                                    await triggerSystemSignal('user_signals', u.id);
                                                    setUsers(prev => prev.map(usr => usr.id === u.id ? { ...usr, completedCoursesOverride: nextCompleted } : usr));
                                                  } catch (err) {
                                                    console.error("Error overriding course complete:", err);
                                                    showCiyaToast("Failed to update course override complete. Please try again.");
                                                  }
                                                }}
                                                className={`shrink-0 px-2 py-1 rounded text-[9px] font-black uppercase transition-all border-0 cursor-pointer ${
                                                  isCompleted 
                                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white' 
                                                    : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                                                }`}
                                              >
                                                {isCompleted ? "✓ Completed" : "Mark Completed"}
                                              </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ))}

        {section('Courses & Unlock Overrides', (
          <>
                                        {/* Course Switcher Section */}
                            <div className="mt-6 pt-6 border-t border-slate-200">
                              <h4 className="font-extrabold uppercase text-[10px] text-indigo-700 tracking-wider flex items-center gap-1.5 mb-3 bg-indigo-50 px-2.5 py-1 rounded-md inline-flex select-none">
                                <span>🎓</span> Administrative Course Switcher (Change Active Pathway)
                              </h4>
                              <p className="text-xs text-slate-500 mb-4 font-semibold leading-relaxed">
                                Use this panel to immediately re-route the student's assigned learning curriculum. This will update the student's homepage, milestones, and active lessons instantly.
                              </p>

                              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col gap-3">
                                <div className="flex-1">
                                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Select New Target Course Path</label>
                                  <CustomDropdown
                                    value={selectedCourses[u.id] !== undefined ? selectedCourses[u.id] : (getUserRegisteredCourses(u)[0]?.id || "")}
                                    options={[
                                      { label: '-- Choose a course pathway --', value: '', disabled: true },
                                      ...allCourses.filter(c => !c.isCloned).map(course => ({
                                        label: course.title,
                                        value: course.id
                                      }))
                                    ]}
                                    onChange={(val) => {
                                      setSelectedCourses(prev => ({ ...prev, [u.id]: val }));
                                      if (courseSwitchConfirmId === u.id) {
                                        setCourseSwitchConfirmId(null);
                                      }
                                    }}
                                    className="w-full"
                                    theme="indigo"
                                  />
                                </div>

                                <div className="flex flex-col gap-2">
                                  <label className="flex items-start gap-2 cursor-pointer select-none text-xs text-slate-700 font-semibold">
                                    <input
                                      type="checkbox"
                                      id={`clear-progress-chk-${u.id}`}
                                      checked={clearProgressMap[u.id] !== undefined ? clearProgressMap[u.id] : false}
                                      onChange={(e) => {
                                        setClearProgressMap(prev => ({ ...prev, [u.id]: e.target.checked }));
                                      }}
                                      className="accent-indigo-600 rounded bg-white w-4 h-4"
                                    />
                                    <span>Reset progress of this target course only (Warning: Wipes progress for this specific course)</span>
                                  </label>
                                  <button
                                    type="button"
                                    id={`btn-course-switch-${u.id}`}
                                    onClick={() => {
                                      const selectedId = selectedCourses[u.id] !== undefined ? selectedCourses[u.id] : (getUserRegisteredCourses(u)[0]?.id || "");
                                      const clearProgress = clearProgressMap[u.id] !== undefined ? clearProgressMap[u.id] : false;

                                      if (!selectedId) {
                                        showCiyaToast("Please select a target course first.");
                                        return;
                                      }

                                      if (courseSwitchConfirmId !== u.id) {
                                        setCourseSwitchConfirmId(u.id);
                                        return;
                                      }

                                      setCourseSwitchConfirmId(null);
                                      handleSwitchCourse(u.id, selectedId, clearProgress);
                                    }}
                                    className={`px-4 py-2 w-full font-extrabold text-xs uppercase tracking-wide rounded-xl shadow-md transition-all duration-200 border-0 cursor-pointer text-center ${
                                      courseSwitchConfirmId === u.id
                                        ? 'bg-amber-500 hover:bg-amber-600 text-white animate-pulse'
                                        : 'bg-indigo-600 hover:bg-indigo-750 text-white'
                                    }`}
                                  >
                                    {courseSwitchConfirmId === u.id ? '⚠️ Click again to CONFIRM! ⚠️' : 'Change Course Path Now'}
                                  </button>
                                </div>
                              </div>
                            </div>


                                        {/* Registered Courses & Manual Lesson Unlock Override Section */}
                            <div className="mt-6 pt-6 border-t border-slate-200">
                              <h4 className="font-extrabold uppercase text-[10px] text-indigo-700 tracking-wider flex items-center gap-1.5 mb-3 bg-indigo-50 px-2.5 py-1 rounded-md inline-flex select-none">
                                <span>📚</span> Registered Courses & Manual Lesson Unlock Override
                              </h4>
                              <p className="text-xs text-slate-500 mb-4 font-semibold leading-relaxed">
                                Click on any Day (D1 - D5) to manually approve and unlock that day's lessons and assignments for this student, bypassing quiz checks and prerequisite watch requirements.
                              </p>
                              
                              {getUserRegisteredCourses(u).length === 0 ? (
                                <div className="bg-white border rounded-xl p-4 text-center text-xs text-slate-400 font-bold uppercase tracking-wider">
                                  No registered courses found matching student's onboarding pathway.
                                </div>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  {getUserRegisteredCourses(u).map(course => {
                                    const days = course.days || [];
                                    return (
                                      <div key={course.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 transition-colors">
                                        <div className="space-y-0.5">
                                          <span className="text-[9px] font-black uppercase text-indigo-600 tracking-wider">Course Pathway</span>
                                          <h5 className="font-extrabold text-slate-900 text-xs truncate max-w-[200px]" title={course.title}>{course.title}</h5>
                                          <p className="text-[10px] text-slate-400 font-semibold">ID: {course.id} • {days.length} days total</p>
                                        </div>
                                        
                                        <div className="flex flex-wrap gap-1.5 items-center">
                                          {[0, 1, 2, 3, 4].map((dayIdx) => {
                                            const dayNumber = dayIdx + 1;
                                            const isUnlocked = u.manualDayUnlock?.[course.id || '']?.[dayIdx] === true;
                                            
                                            return (
                                              <button
                                                key={dayIdx}
                                                type="button"
                                                onClick={() => handleToggleDayUnlock(u.id, course.id || '', dayIdx, isUnlocked)}
                                                className={`h-8 px-2.5 text-xs font-black rounded-lg border flex items-center gap-1 transition-all shadow-sm cursor-pointer select-none ${
                                                  isUnlocked
                                                    ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                                                }`}
                                                title={`Toggle Day ${dayNumber} Manual Unlock Override`}
                                              >
                                                <span>D{dayNumber}</span>
                                                {isUnlocked ? (
                                                  <span className="text-[9px] font-bold">✓</span>
                                                ) : (
                                                  <span className="text-slate-400 text-[9px] font-bold">🔒</span>
                                                )}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          
          </>
        ))}
      </div>
    );
  };


  return (
    <div>
      {/* Website Branding Settings */}
      {hasBrandingPermission && (
        <div className="space-y-4 mb-6 animate-fade-in">
          {/* Branding Logo Card */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 max-w-2xl">
            <div>
              <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider mb-1">Branding Identity</h3>
              <p className="text-xs text-slate-500 font-semibold">Configure custom banner display logo across the main student workspace interface.</p>
            </div>
            <div className="flex items-center justify-between gap-4 w-full sm:w-auto">
              <div className="flex items-center gap-2 bg-slate-900 p-2.5 rounded-2xl border border-slate-700 shadow-inner shrink-0">
                <BrandingLogo size="xs" />
                {currentLogo && (
                  <button 
                    onClick={handleResetLogo}
                    title="Reset to default text logo"
                    className="p-1.5 hover:bg-slate-800 text-rose-450 hover:text-rose-355 rounded-lg transition-colors bg-transparent border-0 cursor-pointer ml-1 flex items-center justify-center"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 px-4 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs uppercase tracking-wide rounded-xl shadow-md transition-all duration-200 cursor-pointer hover:-translate-y-0.5 border-0 shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>{logoUploading ? "Uploading..." : "Upload Logo"}</span>
                <input 
                  type="file" 
                  accept="image/*" 
                  onChange={handleLogoUpload} 
                  className="hidden" 
                  disabled={logoUploading}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {tierFilter === 'beginner' && (
      <>
      {/* Cohort Management Dashboard */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1 md:max-w-md">
            <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>📦</span> Cohort Management
            </h3>
            <p className="text-xs text-slate-500 font-semibold leading-relaxed">
              Create student cohorts to group registrations and manage onboarding periods. New registrants are automatically assigned to the designated <strong className="text-indigo-600">Active Cohort</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6 w-full min-w-0">
            {/* Create cohort: field with the Create button under it */}
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">New Cohort</span>
              <input
                type="text"
                placeholder="New Cohort (e.g. Cohort 2)"
                value={newCohortName}
                onChange={(e) => setNewCohortName(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none text-xs text-slate-800 font-semibold w-full bg-white"
              />
              <button
                onClick={handleCreateCohort}
                disabled={isCreatingCohort}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-750 text-white font-extrabold text-xs uppercase tracking-wide rounded-xl shadow transition-all duration-150 disabled:opacity-50 border-0 cursor-pointer w-full"
              >
                {isCreatingCohort ? "Creating..." : "Create"}
              </button>
            </div>

            {/* Registration Intake: open/close toggle under the label */}
            <div className="flex flex-col gap-1.5 min-w-0" title="When OPEN, the landing page's Start for Free buttons send new students into the onboarding signup form. When CLOSED, they go to the waiting list instead.">
              <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">Registrations</span>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={handleToggleOnboardingActive}
                  role="switch"
                  aria-checked={cohortsConfig.onboardingActive}
                  className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full shadow transition-colors duration-200 border-0 cursor-pointer ${cohortsConfig.onboardingActive ? 'bg-emerald-600' : 'bg-slate-300'}`}
                >
                  <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${cohortsConfig.onboardingActive ? 'translate-x-8' : 'translate-x-1'}`} />
                </button>
                <span className={`text-xs font-extrabold uppercase tracking-wide ${cohortsConfig.onboardingActive ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {cohortsConfig.onboardingActive ? 'Open' : 'Closed'}
                </span>
              </div>
            </div>

            {/* Active cohort dropdown under the label */}
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">Active Cohort</span>
              <CustomDropdown
                value={cohortsConfig.activeCohort}
                onChange={(val) => handleChangeActiveCohort(val)}
                options={cohortsConfig.cohortsList.map(cohort => ({
                  label: cohort,
                  value: cohort
                }))}
                className="w-full"
                theme="indigo"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Student Automatic Approval Settings */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm mb-6 animate-fade-in">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1 md:max-w-xl">
            <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>⚡</span> Automatic Student Approval
            </h3>
            <p className="text-xs text-slate-500 font-semibold leading-relaxed">
              When <strong className="text-emerald-600">ON</strong>, newly registered students will be approved automatically. They will bypass the admin pending review queue and gain immediate dashboard access. When <strong className="text-rose-550">OFF</strong>, students will remain pending until manually approved.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 bg-slate-50 border border-slate-200 p-1.5 rounded-2xl">
            <button
              onClick={handleToggleAutoApproval}
              disabled={isUpdatingAutoApproval}
              className={`px-5 py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all duration-150 border-0 cursor-pointer ${
                !autoApprovalEnabled
                  ? 'bg-rose-600 text-white shadow-md'
                  : 'bg-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              OFF
            </button>
            <button
              onClick={handleToggleAutoApproval}
              disabled={isUpdatingAutoApproval}
              className={`px-5 py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all duration-150 border-0 cursor-pointer ${
                autoApprovalEnabled
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'bg-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              ON
            </button>
          </div>
        </div>
      </div>

      {/* App-Only Access Enforcement */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm mb-6 animate-fade-in">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1 md:max-w-xl">
            <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>📱</span> App-Only Course Access
            </h3>
            <p className="text-xs text-slate-500 font-semibold leading-relaxed">
              When <strong className="text-emerald-600">ON</strong>, on phones the course portal only opens inside the installed CIYA app: every student request is checked live on the server, and mobile browsers are refused instantly. Desktop browsers and the installed app always work, and the landing page plus all forms stay open on the web. When <strong className="text-rose-550">OFF</strong>, the course portal can be opened through the web on both mobile and desktop.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 bg-slate-50 border border-slate-200 p-1.5 rounded-2xl">
            <button
              onClick={handleToggleAppGate}
              disabled={isUpdatingAppGate}
              className={`px-5 py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all duration-150 border-0 cursor-pointer ${
                !appGateEnforced
                  ? 'bg-rose-600 text-white shadow-md'
                  : 'bg-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              OFF
            </button>
            <button
              onClick={handleToggleAppGate}
              disabled={isUpdatingAppGate}
              className={`px-5 py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all duration-150 border-0 cursor-pointer ${
                appGateEnforced
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'bg-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              ON
            </button>
          </div>
        </div>
      </div>

      </>
      )}

      <div className="flex flex-col mb-6 gap-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-800">Students & Onboarding Stats</h1>
            <div className="flex gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200" role="tablist" aria-label="Course tier">
              {([['beginner', 'Beginner'], ['advanced', 'Advanced'], ['masterclass', 'Masterclass']] as const).map(([t, label]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => { setTierFilter(t); setFilterTierCourse(''); if (t !== 'beginner') setFilterCohort('All'); }}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide transition-all duration-150 border-0 cursor-pointer ${tierFilter === t ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              onClick={() => fetchUsers(filterCohort, true)}
              disabled={isRefreshing}
              className={`p-1.5 px-3 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-50 cursor-pointer shadow-sm transition-all flex items-center gap-1.5 text-xs font-bold ${isRefreshing ? 'opacity-60 cursor-not-allowed' : ''}`}
              title="Force sync latest student data from Firestore"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-550' : ''}`} />
              <span>{isRefreshing ? 'Syncing...' : 'Sync Live'}</span>
            </button>
            {(users.some(u => (u as any).adminCode) || purgingLegacy) && (
              <button
                onClick={handlePurgeLegacyCodes}
                disabled={purgingLegacy}
                className="p-1.5 px-3 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 bg-white cursor-pointer shadow-sm flex items-center gap-1.5 text-xs font-bold"
                title="One-time cleanup: remove the unused legacy admin code from every student profile"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{purgingLegacy ? 'Removing...' : 'Remove legacy codes'}</span>
              </button>
            )}
          </div>
          
          <div className="relative w-full md:w-64">
            <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              placeholder="Search students..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none text-slate-800 bg-white"
            />
          </div>
        </div>

        <div className="bg-white p-4 rounded-lg shadow-sm border border-slate-200 flex flex-wrap gap-4 items-center">
          <div className="flex items-center gap-2 text-slate-500 font-medium mr-2">
            <Filter className="w-4 h-4" /> Filters:
          </div>
          
          {/* Cohort filter */}
          {tierFilter === 'beginner' && (
            <CustomDropdown
              value={filterCohort}
              onChange={(val) => setFilterCohort(val)}
              options={[
                { label: "All Cohorts (Aggregated)", value: "All" },
                ...allAvailableCohorts.map(cohort => ({
                  label: `${cohort} ${cohortsConfig.activeCohort === cohort ? "(Active)" : ""}`,
                  value: cohort
                }))
              ]}
              className="min-w-[180px]"
              theme="indigo"
            />
          )}

          <CustomDropdown
            value={sortDate}
            onChange={(val) => setSortDate(val)}
            options={[
              { label: "Date Registered (Newest)", value: "desc" },
              { label: "Date Registered (Oldest)", value: "asc" }
            ]}
            className="min-w-[180px]"
            theme="light"
          />

          <CustomDropdown
            value={filterApproval}
            onChange={(val) => setFilterApproval(val)}
            options={[
              { label: "All Approvals", value: "" },
              { label: "Pending Review", value: "pending" },
              { label: "Approved Applications", value: "approved" },
              { label: "Disapproved Applications", value: "disapproved" }
            ]}
            className="min-w-[180px]"
            theme="light"
          />

          <CustomDropdown
            value={filterGender}
            onChange={(val) => setFilterGender(val)}
            options={[
              { label: "All Genders", value: "" },
              { label: "Male", value: "male" },
              { label: "Female", value: "female" }
            ]}
            className="min-w-[140px]"
            theme="light"
          />

          {/* Age range filter */}
          <CustomDropdown
            value={filterAgeRange}
            onChange={(val) => setFilterAgeRange(val)}
            options={[
              { label: "All Age Ranges", value: "" },
              ...['15-20', '21-25', '26-30', '31-35', '36+'].map(age => ({
                label: `${age} years`,
                value: age
              }))
            ]}
            className="min-w-[140px]"
            theme="light"
          />

          {/* Education level filter */}
          <CustomDropdown
            value={filterEducationLevel}
            onChange={(val) => setFilterEducationLevel(val)}
            options={[
              { label: "All Education Levels", value: "" },
              ...['SSCE', 'Undergraduate', 'Graduate'].map(edu => ({
                label: edu,
                value: edu
              }))
            ]}
            className="min-w-[160px]"
            theme="light"
          />

          {/* Learning tool filter */}
          <CustomDropdown
            value={filterLearningTool}
            onChange={(val) => setFilterLearningTool(val)}
            options={[
              { label: "All Learning Tools", value: "" },
              ...['Mobile Phone', 'Laptop'].map(tool => ({
                label: tool,
                value: tool
              }))
            ]}
            className="min-w-[160px]"
            theme="light"
          />

          {tierFilter === 'beginner' && (
                    <CustomDropdown
              value={filterCourse}
              onChange={(val) => setFilterCourse(val)}
              options={[
                { label: "All Path Options", value: "" },
                ...uniqueCourses.map(c => ({
                  label: c,
                  value: c
                }))
              ]}
              className="min-w-[180px]"
              theme="light"
            />
          )}

          {tierFilter !== 'beginner' && tierCourses.length > 0 && (
            <CustomDropdown
              value={filterTierCourse}
              onChange={(val) => setFilterTierCourse(val)}
              options={[
                { label: tierFilter === 'advanced' ? 'All Advanced Courses' : 'All Masterclass Courses', value: '' },
                ...tierCourses.map((c: any) => ({ label: String(c.title || c.id), value: String(c.id) }))
              ]}
              className="min-w-[200px]"
              theme="light"
            />
          )}

          <CustomDropdown
            value={filterState}
            onChange={(val) => setFilterState(val)}
            options={[
              { label: "All States", value: "" },
              ...uniqueStates.map(s => ({
                label: s,
                value: s
              }))
            ]}
            className="min-w-[160px]"
            theme="light"
          />

          <div className="flex items-center gap-1.5 border-l border-slate-200 pl-4 py-1">
            <span className="text-xs text-slate-500 font-bold uppercase tracking-wider">Date range:</span>
            <input 
              type="date" 
              value={filterStartDate}
              onChange={(e) => setFilterStartDate(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800 bg-white outline-none"
              title="Start Registration Date"
            />
            <span className="text-xs text-slate-400">to</span>
            <input 
              type="date" 
              value={filterEndDate}
              onChange={(e) => setFilterEndDate(e.target.value)}
              className="text-xs border border-slate-300 rounded-md px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800 bg-white outline-none"
              title="End Registration Date"
            />
          </div>
          
          {(filterState || filterCourse || filterStatus || filterApproval || filterGender || sortDate !== 'desc' || filterStartDate || filterEndDate || filterCohort !== 'All' || filterAgeRange || filterEducationLevel || filterLearningTool) && (
            <button 
              onClick={() => {
                setFilterState('');
                setFilterCourse('');
                setFilterStatus('');
                setFilterApproval('');
                setFilterGender('');
                setSortDate('desc');
                setFilterStartDate('');
                setFilterEndDate('');
                setFilterCohort('All');
                setFilterAgeRange('');
                setFilterEducationLevel('');
                setFilterLearningTool('');
                setFilterTierCourse('');
              }}
              className="text-sm text-indigo-600 hover:text-indigo-800 font-medium ml-2 cursor-pointer border-0 bg-transparent outline-none"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-white rounded-lg shadow p-5 border-t-4 border-indigo-500">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Total Applicants</h3>
          <p className="text-3xl font-bold text-indigo-600 mt-1">{cohortFilteredUsers.length}</p>
        </div>
        
        <div className="bg-white rounded-lg shadow p-5 border-t-4 border-amber-500">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Pending Review</h3>
          <p className="text-3xl font-bold text-amber-600 mt-1 cursor-pointer" onClick={() => setFilterApproval('pending')}>
            {cohortFilteredUsers.filter(u => !u.approvalStatus || u.approvalStatus === 'Pending').length}
          </p>
        </div>

        <div className="bg-white rounded-lg shadow p-5 border-t-4 border-emerald-500">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Approved Applicants</h3>
          <p className="text-3xl font-bold text-emerald-600 mt-1 cursor-pointer" onClick={() => setFilterApproval('approved')}>
            {cohortFilteredUsers.filter(u => u.approvalStatus === 'Approved').length}
          </p>
        </div>
        
        <div className="bg-white rounded-lg shadow p-5 border-t-4 border-rose-500">
          <h3 className="text-sm font-semibold text-slate-500 uppercase tracking-wider">Disapproved</h3>
          <p className="text-3xl font-bold text-rose-600 mt-1 cursor-pointer" onClick={() => setFilterApproval('disapproved')}>
            {cohortFilteredUsers.filter(u => u.approvalStatus === 'Disapproved').length}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-150 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-slate-800">Showing {filteredUsers.length} of {cohortFilteredUsers.length} total students</span>
              {filterCohort !== 'All' && (
                <span className="text-xs bg-indigo-50 border border-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-semibold">
                  Cohort: {filterCohort}
                </span>
              )}
            </div>
            {searchTerm && (
              <span className="text-xs text-slate-500 italic">
                Filtered by search: "{searchTerm}"
              </span>
            )}
          </div>
          {selectedIds.size > 0 && (
            <div className="px-5 py-3 bg-teal-50 border-b border-teal-200 flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-black text-teal-900">
                {selectedIds.size} student{selectedIds.size === 1 ? '' : 's'} selected
              </span>
              <button
                disabled={bulkBusy}
                onClick={() => bulkRun('approve')}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                Approve Selected
              </button>
              <button
                disabled={bulkBusy}
                onClick={() => bulkRun('disapprove')}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                Disapprove Selected
              </button>
              <button
                disabled={bulkBusy}
                onClick={() => setPendingBulkDelete(true)}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                Delete Selected
              </button>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
              >
                Clear
              </button>
              {bulkBusy && (
                <span className="text-xs font-bold text-teal-700">
                  {bulkOp === 'approve' ? 'Approving…' : bulkOp === 'disapprove' ? 'Disapproving…' : 'Deleting…'}
                </span>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      title="Select all shown students"
                      className="w-4 h-4 accent-teal-600 cursor-pointer"
                    />
                  </th>
                  <th className="px-4 py-3 text-left font-medium text-slate-500 uppercase tracking-wider">Student</th>
                  <th className="px-4 py-3 text-left font-medium text-slate-500 uppercase tracking-wider">Contact</th>
                  <th className="px-4 py-3 text-left font-medium text-slate-500 uppercase tracking-wider">Path Details</th>
                  <th className="px-4 py-3 text-left font-medium text-slate-500 uppercase tracking-wider">Recommended Path</th>
                  <th className="px-4 py-3 text-left font-medium text-slate-500 uppercase tracking-wider">Application Review</th>
                  <th className="px-4 py-3 text-center font-medium text-slate-500 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-200">
                {filteredUsers.map((u) => {
                  const isAppPending = !u.approvalStatus || u.approvalStatus === 'Pending';
                  
                  return (
                    <React.Fragment key={u.id}>
                      <tr className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-4 py-3 w-10">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(u.id)}
                            onChange={() => toggleSelect(u.id)}
                            className="w-4 h-4 accent-teal-600 cursor-pointer"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 leading-tight mb-1">{u.fullName || '-'}</div>
                          <div className="text-slate-500 text-xs">{u.gender ? `${u.gender} • ` : ''}{u.state || '-'}</div>
                          
                          {u.hasYearBadge && (() => {
                            const expMs = badgeExpiryMs(u);
                            const badgeActive = expMs > 0 && Date.now() <= expMs;
                            return (
                              <div className="mt-1">
                                {badgeActive ? (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[9px] font-black tracking-wider uppercase rounded bg-amber-100 text-amber-800 border border-amber-200">
                                    🏷️ Year Badge
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[9px] font-black tracking-wider uppercase rounded bg-rose-100 text-rose-700 border border-rose-200">
                                    🏷️ Badge Expired
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                          
                          {accessCodes[u.id] && (
                            <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                              <span className="px-1.5 py-0.5 bg-amber-50 text-amber-800 border border-amber-200/60 rounded font-mono font-black text-xs select-all shadow-sm">
                                🔑 {accessCodes[u.id]}
                              </span>
                              <button 
                                onClick={() => {
                                  navigator.clipboard.writeText(accessCodes[u.id]);
                                  showCiyaToast(`Copied access code: ${accessCodes[u.id]}`);
                                }}
                                className="text-[9px] text-slate-600 hover:text-slate-900 font-extrabold bg-slate-50 border border-slate-200/80 px-1.5 py-0.5 rounded cursor-pointer transition-all hover:bg-slate-100"
                                title="Copy student access code"
                              >
                                Copy
                              </button>
                            </div>
                          )}
                                                </td>
                        <td className="px-4 py-3 text-slate-800">
                          <div className="font-semibold text-xs text-indigo-900">{u.email}</div>
                          <div className="text-slate-600 text-xs mt-0.5 font-mono">{u.whatsapp || '-'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-900 font-medium text-xs break-words max-w-[200px] line-clamp-2" title={u.intent}>
                            {u.intent}
                          </div>
                          <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider mt-1">Level: {u.experience || 'None'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex px-2 py-0.5 text-xs font-bold rounded bg-slate-100 text-slate-800">
                            {u.recommendedPath || u.courseType || u.pathwaySelection || 'Standard Path'}
                          </span>
                          {u.courseType && u.courseType !== u.recommendedPath && (
                            <div className="text-slate-500 text-xs mt-1">
                              <span className="font-semibold text-slate-700">{u.courseType}</span>
                              {u.pathwaySelection && u.pathwaySelection !== u.courseType ? ` - ${u.pathwaySelection}` : ''}
                            </div>
                          )}
                          {Array.isArray(u.registeredCourses) && u.registeredCourses.length > 0 && (() => {
                            const renderedSet = new Set<string>();
                            const displayCourses: { title: string; isAdv: boolean }[] = [];
                            
                            u.registeredCourses.forEach((rc: string) => {
                              if (!rc || typeof rc !== 'string' || !rc.trim()) return;
                              const lower = rc.trim().toLowerCase();
                              const matched = allCourses.find(c =>
                                (c.id && String(c.id).toLowerCase() === lower) ||
                                (c.title && String(c.title).toLowerCase() === lower)
                              );
                              const displayTitle = matched?.title || rc;
                              const key = displayTitle.toLowerCase().trim();
                              if (!renderedSet.has(key)) {
                                renderedSet.add(key);
                                const isAdv = matched 
                                  ? (matched.tier === 'advanced' || matched.tier === 'masterclass' || matched.level === 'Advanced' || matched.level === 'Masterclass')
                                  : (lower.includes('adv') || lower.includes('masterclass'));
                                displayCourses.push({ title: displayTitle, isAdv });
                              }
                            });

                            if (displayCourses.length === 0) return null;

                            return (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {displayCourses.map((dc, idx) => (
                                  <span
                                    key={idx}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                                      dc.isAdv
                                        ? 'bg-purple-100 text-purple-800 border border-purple-200'
                                        : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                                    }`}
                                  >
                                    {dc.isAdv ? '⚡' : '📘'} {dc.title}
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {u.approvalStatus === 'Approved' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approved
                            </span>
                          ) : u.approvalStatus === 'Disapproved' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full bg-rose-100 text-rose-800">
                              <AlertCircle className="w-3.5 h-3.5" /> Disapproved
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-800 animate-pulse">
                              <Clock className="w-3.5 h-3.5" /> Pending Review
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-center">
                          <div className="flex items-center justify-center gap-2">
                            <RowActionsDropdown
                              label="Actions"
                              actions={[
                                {
                                  label: 'Approve application',
                                  icon: actionIcons.approve,
                                  success: true,
                                  title: 'Approve User Application',
                                  disabled: u.approvalStatus === 'Approved' || (actionLoading[u.id] !== undefined && actionLoading[u.id] !== null),
                                  onClick: () => handleApprove(u.id),
                                },
                                {
                                  label: 'Disapprove application',
                                  icon: actionIcons.disapprove,
                                  danger: true,
                                  title: 'Disapprove User Application',
                                  disabled: u.approvalStatus === 'Disapproved' || (actionLoading[u.id] !== undefined && actionLoading[u.id] !== null),
                                  onClick: () => handleDisapprove(u.id),
                                },
                                {
                                  label: 'Delete record',
                                  icon: actionIcons.delete,
                                  danger: true,
                                  title: 'Delete student record',
                                  disabled: actionLoading[u.id] !== undefined && actionLoading[u.id] !== null,
                                  onClick: () => setPendingDeleteUser({ id: u.id, name: u.fullName || u.email || 'this student' }),
                                },
                              ]}
                            />
                            <button
                              type="button"
                              onClick={() => setDetailUserId(u.id)}
                              className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 font-bold text-xs hover:bg-indigo-100 transition-all cursor-pointer shadow-sm"
                              title="View full student details"
                            >
                              See Full Details
                            </button>
                          </div>
                        </td>
                      </tr>


                    </React.Fragment>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                      <div className="text-lg font-bold">No Applications Match Filter</div>
                      <div className="text-xs text-slate-400 mt-1">Try resetting or editing your filter search criteria.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {detailUserId && (() => {
        const du: any = users.find((x: any) => x.id === detailUserId);
        return (
          <SlideOver
            open={!!du}
            onClose={() => setDetailUserId(null)}
            title={du ? (du.fullName || du.displayName || 'Student') : ''}
            subtitle={du?.email || ''}
            maxWidth="max-w-lg"
          >
            {du && renderUserDetailsBody(du)}
          </SlideOver>
        );
      })()}

      <ConfirmDialog
        open={pendingBulkDelete}
        title="Delete selected students"
        message={`Delete ${selectedIds.size} student record${selectedIds.size === 1 ? '' : 's'} permanently? This cannot be undone.`}
        confirmLabel="Yes, Delete Permanently"
        onConfirm={() => {
          setPendingBulkDelete(false);
          bulkRun('delete');
        }}
        onCancel={() => setPendingBulkDelete(false)}
      />

      <ConfirmDialog
        open={!!pendingDeleteUser}
        title="Delete student record"
        message={`Delete ${pendingDeleteUser?.name || 'this student'}'s record permanently? This cannot be undone.`}
        confirmLabel="Yes, Delete Permanently"
        onConfirm={() => {
          const t = pendingDeleteUser;
          setPendingDeleteUser(null);
          if (t) performDelete(t.id);
        }}
        onCancel={() => setPendingDeleteUser(null)}
      />
    </div>
  );
}
