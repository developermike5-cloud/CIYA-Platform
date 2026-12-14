import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import CustomDropdown from '../../components/CustomDropdown';
import RowActionsDropdown, { actionIcons } from '../../components/admin/RowActionsDropdown';
import CourseRosterSlideover from '../../components/admin/CourseRosterSlideover';
import { Course } from '../../types';
import { Plus, Trash2, Edit3, Eye, Calendar, Sparkles, Film, ArrowRight, Play, CheckCircle, Copy, Download, Upload } from 'lucide-react';
import { coursesStore } from '../../utils/coursesStore';
import { buildExpressClone, findExpressClone } from '../../utils/expressCourse';
import { publishCoursesToServer } from '../../utils/courseServer';
import { collection, doc, getDocs, getDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { showCiyaToast } from '../../components/CiyaToast';

const SKILLS: Record<string, { label: string, icon: string, color: string, bg: string }> = {
  web: { label: "AI Website Class", icon: "🌐", color: "#0d9488", bg: "#ccfbf1" },
  film: { label: "AI Film Studio Class", icon: "🎬", color: "#7c3aed", bg: "#ede9fe" },
  image: { label: "AI Graphics & Image Class", icon: "🎨", color: "#d97706", bg: "#fef3c7" },
};

function relDate(v: any): string {
  if (!v) return '-';
  try {
    const d = typeof v.toDate === 'function' ? v.toDate() : new Date(v);
    if (isNaN(d.getTime())) return '-';
    const diff = Date.now() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return d.toLocaleDateString();
  } catch {
    return '-';
  }
}

function formatFirestoreDate(timestamp: any): string {
  if (!timestamp) return '-';
  try {
    const d = new Date(timestamp);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString();
    }
  } catch (e) {
    console.error(e);
  }
  return '-';
}

function Badge({ text, color, bg }: { text: string, color: string, bg: string }) {
  return <span style={{ background: bg, color, fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 99, display: "inline-block" }}>{text}</span>;
}

function TierBadge({ tier, price }: { tier: string, price?: number }) {
  const t = (tier || '').toLowerCase();
  const paid = Number(price) > 0 ? ` · \u20a6${Number(price).toLocaleString()}` : ' \u00b7 price not set';
  const m: Record<string, [string, string, string]> = {
    beginner: ["#0d9488", "#ccfbf1", "Beginner \u00b7 Free"],
    advanced: ["#7c3aed", "#ede9fe", `Advanced${paid}`],
    masterclass: ["#d97706", "#fef3c7", `Masterclass${paid}`]
  };
  const [c, b, lab] = m[t] || ["#64748b", "#f1f5f9", tier];
  return <Badge text={lab} color={c} bg={b} />;
}

export default function CoursesAdmin() {
  const [courses, setCourses] = useState<Course[]>(() => coursesStore.getStandardCoursesOnly());
  // Current-cohort students per beginner course, shown inline under each course row.
  const [cohortStudents, setCohortStudents] = useState<{ activeCohort: string; regOpen: boolean; byCourse: Record<string, any[]> } | null>(null);
  const [openRosters, setOpenRosters] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [usersSnap, cohortsSnap] = await Promise.all([
          getDocs(collection(db, 'users')),
          getDoc(doc(db, 'settings', 'cohorts')),
        ]);
        if (!alive) return;
        const users = usersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const activeCohort = cohortsSnap.exists() ? String((cohortsSnap.data() as any).activeCohort || 'Cohort 1') : 'Cohort 1';
        const regOpen = cohortsSnap.exists() ? (cohortsSnap.data() as any).onboardingActive === true : false;
        const all = coursesStore.getCourses();
        const byCourse: Record<string, any[]> = {};
        for (const c of courses) {
          if (!c.id) continue;
          // An express clone of this course holds the student's progress instead
          const expressClone = all.find((x) => x.clonedFromId === c.id && x.isCloned && x.durationMode === 'express');
          // Freshly registered students haven't unlocked yet: match them on the
          // pathway they picked at registration until they have progress.
          // Pathway names from the questionnaire (e.g. "Professional Store
          // Builder") are not course titles, so match the course category the
          // same way the admin Students page does: portfolio / landing /
          // e-commerce keywords on both sides.
          const title = (c.title || '').toLowerCase().trim();
          const courseMeta = [
            c.title, (c as any).skillPath, (c as any).category,
            expressClone?.title, expressClone?.skillPath, expressClone?.category,
          ].filter(Boolean).join(' ').toLowerCase();
          const isCoursePortfolio = courseMeta.includes('portfolio');
          const isCourseLanding = courseMeta.includes('landing') || courseMeta.includes('conversion');
          const isCourseEcommerce = courseMeta.includes('e-commerce') || courseMeta.includes('ecommerce') || courseMeta.includes('store');
          const catOf = (sv: string) =>
            sv.includes('portfolio') ? 'portfolio'
            : (sv.includes('landing') || sv.includes('conversion') || sv.includes('funnel')) ? 'landing'
            : (sv.includes('e-commerce') || sv.includes('ecommerce') || sv.includes('store')) ? 'ecommerce'
            : '';
          const matchesPath = (u: any) => {
            const hay = `${String(u.recommendedPath || '')} ${String(u.courseType || '')} ${String(u.pathwaySelection || '')}`.toLowerCase();
            const exactMatch = !!title && !!hay.trim()
              && (hay.includes(title) || title.includes(hay.trim()));
            // The recommended path is the student's ONE assigned beginner pathway.
            // Interest strings in courseType/pathwaySelection (e.g. "AI Landing Page
            // Creation" on a Store Builder profile) must not pull the student into a
            // second course; they are only consulted when the recommended path names
            // no category at all.
            const primary = catOf(String(u.recommendedPath || '').toLowerCase());
            const courseCat = isCoursePortfolio ? 'portfolio' : isCourseLanding ? 'landing' : isCourseEcommerce ? 'ecommerce' : '';
            if (primary && courseCat) return primary === courseCat || exactMatch;
            const isProfilePortfolio = hay.includes('portfolio');
            const isProfileLanding = hay.includes('landing') || hay.includes('conversion') || hay.includes('funnel');
            const isProfileEcommerce = hay.includes('e-commerce') || hay.includes('ecommerce') || hay.includes('store');
            const categoryMatch = (isProfilePortfolio && isCoursePortfolio)
              || (isProfileLanding && isCourseLanding)
              || (isProfileEcommerce && isCourseEcommerce);
            return categoryMatch || exactMatch;
          };
          byCourse[c.id] = users.filter((u: any) => {
            if (String(u.cohort || '') !== activeCohort) return false;
            const p: any = u.progress || {};
            const reg: string[] = Array.isArray(u.registeredCourses) ? u.registeredCourses : [];
            return !!p[c.id]
              || !!(expressClone && p[expressClone.id])
              || reg.includes(c.id)
              || !!(expressClone && reg.includes(expressClone.id))
              || matchesPath(u);
          });
        }
        setCohortStudents({ activeCohort, regOpen, byCourse });
      } catch (e) {
        console.error('cohort roster load failed:', e);
      }
    })();
    return () => { alive = false; };
  }, [courses]);
  const [cloudPublishStatus, setCloudPublishStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  
  // Filters state
  const [filterSkill, setFilterSkill] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterDuration, setFilterDuration] = useState<string>('all');
  
  // Custom non-blocking modal dialog states for sandboxed iframes
  const [cloneDialogCourse, setCloneDialogCourse] = useState<Course | null>(null);
  const [studentsPanelCourse, setStudentsPanelCourse] = useState<Course | null>(null);
  const [cloneDialogName, setCloneDialogName] = useState<string>('');
  const [deleteDialogCourse, setDeleteDialogCourse] = useState<Course | null>(null);
  const [isPerformingAction, setIsPerformingAction] = useState(false);
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const navigate = useNavigate();

  // Export ALL Beginner/Standard courses as courses.json
  const handleExportAll = () => {
    try {
      const standardList = coursesStore.getStandardCoursesOnly();
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(standardList, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", "courses.json");
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      setImportStatus({
        type: 'success',
        message: 'Successfully exported courses.json file! You can keep this as a backup.'
      });
      setTimeout(() => setImportStatus(null), 6000);
    } catch (err: any) {
      setImportStatus({
        type: 'error',
        message: `Failed to export courses: ${err.message}`
      });
    }
  };

  // Export a SINGLE Beginner/Standard course as JSON
  const handleExportSingle = (c: Course) => {
    try {
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify([c], null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      const slug = c.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      downloadAnchor.setAttribute("download", `beginner_course_${slug || 'syllabus'}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      setImportStatus({
        type: 'success',
        message: `Successfully exported individual course: "${c.title}" as "beginner_course_${slug || 'syllabus'}.json"!`
      });
      setTimeout(() => setImportStatus(null), 6000);
    } catch (err: any) {
      setImportStatus({
        type: 'error',
        message: `Failed to export course: ${err.message}`
      });
    }
  };

  // Import JSON file for beginner courses
  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);

        const coursesToImport = Array.isArray(parsed) ? parsed : [parsed];

        const validated = coursesToImport.map((c: any) => {
          if (!c.title) {
            throw new Error("Each course in the imported array must have a title.");
          }
          return {
            ...c,
            id: c.id || `imported_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            tier: c.tier || 'beginner',
            level: c.level || 'Beginner'
          };
        });

        const currentStandard = coursesStore.getStandardCoursesOnly();
        const map = new Map<string, Course>();
        currentStandard.forEach(c => { if (c.id) map.set(c.id, c); });
        validated.forEach(c => map.set(c.id, c as Course));

        for (const item of validated) {
          coursesStore.saveCourse(item as Course);
        }

        setImportStatus({
          type: 'success',
          message: `Successfully imported ${validated.length} course(s)!`
        });
        setTimeout(() => setImportStatus(null), 6000);
      } catch (err: any) {
        console.error("Error importing JSON file:", err);
        setImportStatus({
          type: 'error',
          message: `Failed to import JSON file: ${err.message}`
        });
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Load courses in real-time by subscribing to coursesStore updates
  useEffect(() => {
    const unsubscribe = coursesStore.subscribe((updatedCourses) => {
      const standard = updatedCourses.filter(c => !(c.tier === 'advanced' || c.tier === 'masterclass' || c.level === 'Advanced' || c.level === 'Masterclass'));
      setCourses(standard);
    });
    // Set initial list just in case
    setCourses(coursesStore.getStandardCoursesOnly());
    return () => unsubscribe();
  }, []);

  // Inline DB Actions replaced with frontend local actions
  const handleTogglePublish = (courseId: string, isCurrentlyPublished: boolean) => {
    const nextStatus = isCurrentlyPublished ? 'draft' : 'published';
    const nextPublishStatus = nextStatus === 'published' ? 'Published' : 'Draft';
    
    const target = courses.find(c => c.id === courseId);
    if (target) {
      const updated = {
        ...target,
        status: nextStatus as any,
        publish_status: nextPublishStatus as any
      };
      coursesStore.saveCourse(updated);
    }
  };

  const handleToggleLock = (courseId: string, currentLocked: boolean) => {
    const nextLocked = !currentLocked;
    
    const target = courses.find(c => c.id === courseId);
    if (target) {
      const updated = {
        ...target,
        isLocked: nextLocked
      };
      coursesStore.saveCourse(updated);
    }
  };

  const confirmDeleteCourse = async () => {
    if (!deleteDialogCourse?.id) return;
    setIsPerformingAction(true);
    try {
      await coursesStore.deleteCourse(deleteDialogCourse.id);
      setDeleteDialogCourse(null);
    } catch (e) {
      console.error(e);
      showCiyaToast('Failed to delete course.');
    } finally {
      setIsPerformingAction(false);
    }
  };

  // EXPRESS VERSION: one-click express clone of a beginner course for
  // returning students (dictated arrangement, 2026-12-14): 3 modules, no
  // assignments, quizzes kept. Built from the admin's CURRENT course content
  // and published to the protected store immediately, so the routing on the
  // student side can find it the moment it exists.
  const handleCreateExpress = async (c: Course) => {
    if (!c.id) return;
    setIsPerformingAction(true);
    try {
      const existing = findExpressClone(coursesStore.getCourses(), c.id);
      if (existing) {
        showCiyaToast(`"${c.title}" already has an express version ("${existing.title}"). Open it in the course editor to edit it.`);
        return;
      }
      const clone = buildExpressClone(c);
      await coursesStore.saveCourse(clone);
      setCourses(coursesStore.getStandardCoursesOnly());
      const res = await publishCoursesToServer([clone]);
      if (res.ok) {
        showCiyaToast(`Express version created and published: "${clone.title}" (3 modules, no assignments).`);
      } else {
        showCiyaToast(`Express version created, but publishing failed: ${res.error || 'unknown error'}`);
      }
    } catch (err: any) {
      console.error("Error creating express version:", err);
      showCiyaToast("Failed to create the express version. Error: " + (err?.message || err));
    } finally {
      setIsPerformingAction(false);
    }
  };

  const confirmCloneCourse = async () => {
    if (!cloneDialogCourse) return;
    const clonedTitle = cloneDialogName.trim() || `${cloneDialogCourse.title} (Clone)`;
    setIsPerformingAction(true);

    try {
      await coursesStore.cloneCourse(cloneDialogCourse, clonedTitle);
      setCloneDialogCourse(null);
      showCiyaToast(`Course cloned successfully! Saved as Draft: "${clonedTitle}".`);
    } catch (err: any) {
      console.error("Error cloning course:", err);
      showCiyaToast("Failed to clone course. Error: " + err.message);
    } finally {
      setIsPerformingAction(false);
    }
  };

  // Stats summary calculation
  const totalCourses = courses.length;

  const publishedCoursesCount = courses.filter(c => c.status === 'published' || c.publish_status === 'Published').length;
  const totalVideosCount = courses.reduce((acc, c) => acc + (c.days?.reduce((sum, d) => sum + (d.videos?.length || 0), 0) || 0), 0);
  const totalChecksCount = courses.reduce((acc, c) => acc + (c.days?.reduce((sum, d) => sum + (d.videos?.filter(v => v.checkType && v.checkType !== 'none').length || 0), 0) || 0), 0);

  // Apply selectors
  const filteredCourses = courses.filter(c => {
    const matchesSkill = filterSkill === 'all' || c.skill === filterSkill;
    const matchesStatus = filterStatus === 'all' || 
                         (filterStatus === 'published' && (c.status === 'published' || c.publish_status === 'Published')) ||
                         (filterStatus === 'draft' && (c.status === 'draft' || c.publish_status === 'Draft'));
    const matchesDuration = filterDuration === 'all' || c.durationMode === filterDuration;
    return matchesSkill && matchesStatus && matchesDuration;
  });

  return (
    <div className="space-y-6 font-sans pb-10">
      {/* Real-time stats widgets */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Total Courses", num: totalCourses, icon: "📚", colorBg: "bg-teal-50 border-teal-100 text-teal-700" },
          { label: "Published Tracks", num: publishedCoursesCount, icon: "🚀", colorBg: "bg-emerald-50 border-emerald-100 text-emerald-700" },
          { label: "Syllabus Lessons", num: totalVideosCount, icon: "🎬", colorBg: "bg-indigo-50 border-indigo-100 text-indigo-700" },
          { label: "Interactive Checks", num: totalChecksCount, icon: "🧠", colorBg: "bg-amber-50 border-amber-100 text-amber-700" },
        ].map((s, idx) => (
          <div key={idx} className={`p-4 rounded-2xl border bg-white flex items-center justify-between shadow-sm`}>
            <div className="space-y-1">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider block">{s.label}</span>
              <span className="text-2xl font-black text-slate-800 leading-none">{s.num}</span>
            </div>
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl select-none shadow-inner border font-bold ${s.colorBg}`}>
              {s.icon}
            </div>
          </div>
        ))}
      </div>

      {/* Import/Export Status Feedback Banner */}
      {importStatus && (
        <div className={`p-4 rounded-xl border font-semibold text-xs flex items-center justify-between ${
          importStatus.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          <span>{importStatus.message}</span>
          <button type="button" onClick={() => setImportStatus(null)} className="text-slate-400 hover:text-slate-700 font-bold ml-2">✕</button>
        </div>
      )}

      {/* Control panel and filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">Filter by Skill</label>
            <CustomDropdown
              value={filterSkill}
              options={[
                { label: 'All Skills Category', value: 'all' },
                ...Object.entries(SKILLS).map(([k, v]) => ({ label: v.label, value: k }))
              ]}
              onChange={val => setFilterSkill(val)}
              className="w-44"
            />
          </div>
          <div>
            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">Filter by Status</label>
            <CustomDropdown
              value={filterStatus}
              options={[
                { label: 'All Statuses', value: 'all' },
                { label: 'Published', value: 'published' },
                { label: 'Draft Only', value: 'draft' }
              ]}
              onChange={val => setFilterStatus(val)}
              className="w-40"
            />
          </div>
          <div>
            <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">Filter by Duration</label>
            <CustomDropdown
              value={filterDuration}
              options={[
                { label: 'All Durations', value: 'all' },
                { label: 'Standard', value: 'standard' },
                { label: 'Express', value: 'express' }
              ]}
              onChange={val => setFilterDuration(val)}
              className="w-40"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          {/* Export JSON Button */}
          <button
            type="button"
            onClick={handleExportAll}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg transition-all cursor-pointer text-xs flex items-center gap-1.5 border border-slate-300"
            title="Download courses.json backup"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            Download JSON
          </button>

          {/* Publish live copy to the protected Cloudinary store */}
          <button
            onClick={async () => {
              setCloudPublishStatus('Publishing…');
              const res = await publishCoursesToServer(coursesStore.getStandardCoursesOnly());
              setCloudPublishStatus(
                res.ok
                  ? `Live on Cloudinary: ${res.published} course(s)`
                  : `Publish failed: ${res.error || 'unknown error'}`
              );
              setTimeout(() => setCloudPublishStatus(null), 8000);
            }}
            disabled={cloudPublishStatus === 'Publishing…'}
            className="px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold rounded-lg transition-all cursor-pointer text-xs flex items-center gap-1.5 border border-indigo-200 disabled:opacity-60"
          >
            {cloudPublishStatus || '☁️ Publish to Cloudinary'}
          </button>

          {/* Import JSON Button */}
          <label className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg transition-all cursor-pointer text-xs flex items-center gap-1.5 border border-slate-300">
            <Upload className="w-3.5 h-3.5 text-slate-600" />
            Import JSON
            <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
          </label>

          <Link
            to="/admin/courses/new"
            className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-black rounded-lg shadow-md hover:-translate-y-0.5 transition-all cursor-pointer text-xs flex items-center gap-1.5 border-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Create New Course
          </Link>
        </div>
      </div>

      {/* Courses table / view card */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border">
          <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="font-semibold text-xs text-slate-500">Querying Course Library...</p>
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border shadow-sm border-slate-200">
          <div className="text-4xl mb-3">📬</div>
          <h4 className="text-base font-black text-slate-700">No matching tracks in view</h4>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 leading-relaxed font-medium">
            There are no courses currently uploaded that match your selection. Reset your dropdown parameters or append a fresh course tracking module!
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50/50">
              <tr>
                <th className="px-5 py-3 text-left text-[9px] font-black text-slate-400 uppercase tracking-widest">Course Concept</th>
                <th className="px-5 py-3 text-left text-[9px] font-black text-slate-400 uppercase tracking-widest">Metadata Tags</th>
                <th className="px-5 py-3 text-left text-[9px] font-black text-slate-400 uppercase tracking-widest">Daily Syllabus / Scope</th>
                <th className="px-5 py-3 text-left text-[9px] font-black text-slate-400 uppercase tracking-widest">Added Date</th>
                <th className="px-5 py-3 text-right text-[9px] font-black text-slate-400 uppercase tracking-widest">Management Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-slate-100">
              {filteredCourses.map((c) => {
                const sk = SKILLS[c.skill || 'web'];
                const vids = c.days?.reduce((sum, d) => sum + (d.videos?.length || 0), 0) || 0;
                const checks = c.days?.reduce((sum, d) => sum + (d.videos?.filter(v => v.checkType && v.checkType !== 'none').length || 0), 0) || 0;
                const isPublished = c.status === 'published' || c.publish_status === 'Published';
                
                // Inline roster shows live registrations only while the registration toggle is OPEN;
                // once it is closed the list disappears here and stays reachable via Students & Stats
                // and each course's Students button.
                const roster = cohortStudents && cohortStudents.regOpen ? (cohortStudents.byCourse[c.id!] || []) : null;
                const isRosterOpen = openRosters[c.id!] !== false;

                return (
                  <React.Fragment key={c.id}>
                  <tr className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-5 py-4 whitespace-nowrap">
                      <div className="flex gap-3.5 items-center">
                        <div className="w-10 h-10 rounded-xl bg-slate-50 border flex items-center justify-center text-xl shrink-0 shadow-inner">
                          {sk?.icon || "📘"}
                        </div>
                        <div className="min-w-0">
                          <div className="font-extrabold text-sm text-slate-800 leading-tight truncate max-w-xs">{c.title}</div>
                          <div className="text-[10px] text-slate-400 font-medium mt-1 truncate max-w-xs">{c.tagline || c.subtitle || "Zero sub-theme tags outlined"}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <div className="flex flex-col gap-1 items-start">
                        {sk?.label && (
                          <Badge text={sk.label} color={sk.color} bg={sk.bg} />
                        )}
                        <div className="flex gap-1">
                          <TierBadge tier={c.tier || 'beginner'} price={c.price} />
                          <span className={`px-2 py-0.5 rounded text-[10px] items-center font-bold ${
                            isPublished ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {isPublished ? 'Published' : 'Draft'}
                          </span>
                          {c.isLocked && (
                            <span className="px-2 py-0.5 rounded text-[10px] items-center font-bold bg-amber-50 border border-amber-200 text-amber-800">
                              🔒 Locked
                            </span>
                          )}
                          {c.durationMode && (
                            <span className={`px-2 py-0.5 rounded text-[10px] items-center font-bold ${
                              c.durationMode === 'express' ? 'bg-orange-100 text-orange-800 border border-orange-200' : 'bg-sky-100 text-sky-800 border border-sky-200'
                            }`}>
                              ⏱️ {c.durationMode === 'express' ? 'Express' : 'Standard'}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <div className="space-y-0.5 text-xs font-semibold text-slate-600">
                        <div className="flex items-center gap-1">
                          <span>🎬</span> {vids} Lessons uploaded
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-400 font-bold">
                          <span>🧠</span> {checks} Study checks set
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-xs font-bold text-slate-500 font-mono">
                      {formatFirestoreDate(c.createdAt)}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1.5 text-xs font-bold">
                        <button
                                                  type="button"
                                                  onClick={() => setStudentsPanelCourse(c)}
                                                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-bold text-xs hover:bg-slate-100 transition-all cursor-pointer"
                                                  title="View this course's students"
                                                >
                                                  👥 Students
                                                </button>
                                                  <Link
                          to={`/admin/courses/${c.id}`}
                          className="px-3 py-1.5 bg-white border-2 border-slate-300 rounded-lg text-slate-800 font-extrabold hover:bg-slate-50 transition-all shadow-sm"
                        >
                          Edit
                        </Link>
                        <RowActionsDropdown
                          label="Actions"
                          actions={[
                            {
                              label: c.isLocked ? 'Unlock course' : 'Lock course',
                              icon: c.isLocked ? actionIcons.unlock : actionIcons.lock,
                              onClick: () => handleToggleLock(c.id!, !!c.isLocked),
                              title: c.isLocked ? 'Unlock this course' : 'Lock this course',
                            },
                            {
                              label: isPublished ? 'Unpublish' : 'Publish',
                              icon: isPublished ? actionIcons.unpublish : actionIcons.publish,
                              onClick: () => handleTogglePublish(c.id!, isPublished),
                            },
                            {
                              label: 'Clone course',
                              icon: actionIcons.clone,
                              onClick: () => {
                                setCloneDialogCourse(c);
                                setCloneDialogName(`${c.title} (Clone)`);
                              },
                            },
                            ...(c.tier === 'beginner' && !c.isCloned && c.durationMode !== 'express' ? [
                              {
                                label: 'Create Express Version',
                                icon: actionIcons.clone,
                                onClick: () => handleCreateExpress(c),
                                title: 'Create the 3-module express version for returning students',
                              },
                            ] : []),
                            {
                              label: 'Export JSON',
                              icon: actionIcons.export,
                              onClick: () => handleExportSingle(c),
                            },
                            {
                              label: 'Delete course',
                              icon: actionIcons.delete,
                              danger: true,
                              onClick: () => setDeleteDialogCourse(c),
                              title: 'Delete this course permanently',
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                  {roster !== null && (
                    <tr className="bg-slate-50/50">
                      <td colSpan={5} className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() => setOpenRosters((prev) => ({ ...prev, [c.id!]: prev[c.id!] === false ? true : false }))}
                          className="w-full flex items-center gap-2 text-left group"
                        >
                          <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 group-hover:text-slate-600 transition-colors">
                            {cohortStudents.activeCohort} students &middot; {roster.length} enrolled
                          </span>
                          <span className={`ml-auto text-slate-400 text-sm leading-none transition-transform ${isRosterOpen ? 'rotate-180' : ''}`}>&#9662;</span>
                        </button>
                        {!isRosterOpen ? null : roster.length === 0 ? (
                          <div className="text-xs font-semibold text-slate-400 py-1">
                            No {cohortStudents.activeCohort} students enrolled in this course yet.
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1.5 mt-2">
                            {roster.map((u: any) => (
                              <div key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs font-semibold text-slate-600 bg-white border border-slate-100 rounded-lg px-3 py-2">
                                <span className="font-black text-slate-800">{u.fullName || u.displayName || 'Student'}</span>
                                <span className="text-slate-500">{u.email || u.id}</span>
                                {u.whatsapp ? <span className="text-slate-500">WhatsApp: {u.whatsapp}</span> : null}
                                {u.gender ? <span className="text-slate-500">{u.gender}</span> : null}
                                {u.ageRange ? <span className="text-slate-500">{u.ageRange}</span> : null}
                                {(() => {
                                  const stuActive = (u as any).tempPasswordActive !== true && (u as any).passwordChangeRequired !== true;
                                  return (
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${stuActive ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                      {stuActive ? 'Active' : 'Not active'}
                                    </span>
                                  );
                                })()}
                                <span className="text-slate-400 text-[10px] font-bold ml-auto shrink-0">{relDate(u.createdAt)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
                );
              })}
            </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Custom Delete Confirmation Modal */}
      {deleteDialogCourse && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 text-left">
            <h3 className="text-lg font-black text-slate-900 mb-2">🗑️ Delete Course Permanently?</h3>
            <p className="text-xs text-slate-500 mb-4 leading-relaxed">
              Are you absolutely sure you want to delete <span className="font-extrabold text-slate-800">"{deleteDialogCourse.title}"</span>? All modules, days, lesson videos, resources, quizzes, and student submissions will be lost forever. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isPerformingAction}
                onClick={() => setDeleteDialogCourse(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isPerformingAction}
                onClick={confirmDeleteCourse}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold rounded-xl transition-all cursor-pointer disabled:opacity-50"
              >
                {isPerformingAction ? 'Deleting...' : 'Yes, Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Clone Prompt Modal */}
      {cloneDialogCourse && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 text-left">
            <h3 className="text-lg font-black text-slate-900 mb-2">📋 Clone & Duplicate Course</h3>
            <p className="text-xs text-slate-500 mb-4 leading-relaxed">
              This will create a draft duplicate of <span className="font-extrabold text-slate-800">"{cloneDialogCourse.title}"</span> including all day configurations, video playlists, and assignments. Please specify a title for the clone:
            </p>
            <div className="mb-4">
              <label className="block text-[10px] uppercase font-black text-slate-400 mb-1">New Course Title</label>
              <input
                type="text"
                required
                value={cloneDialogName}
                onChange={(e) => setCloneDialogName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 outline-none focus:border-indigo-400 focus:bg-white transition-all"
                placeholder="Enter cloned course title..."
              />
            </div>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isPerformingAction}
                onClick={() => setCloneDialogCourse(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isPerformingAction || !cloneDialogName.trim()}
                onClick={confirmCloneCourse}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold rounded-xl transition-all cursor-pointer disabled:opacity-50"
              >
                {isPerformingAction ? 'Cloning...' : 'Clone Course'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CourseRosterSlideover
        open={!!studentsPanelCourse}
        onClose={() => setStudentsPanelCourse(null)}
        course={studentsPanelCourse}
      />
    </div>
  );
}