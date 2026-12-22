import { ArrowRight, Award, BookOpen, Clock, ShieldCheck, Terminal, UserCheck } from 'lucide-react';
import { InstitutionalLogoStrip } from '../components/BrandMark.tsx';
import { PublicSiteConfig } from '../types.ts';

interface LandingPageProps {
  config: PublicSiteConfig | null;
  onNavigate: (route: string) => void;
}

export function LandingPage({ config, onNavigate }: LandingPageProps) {
  const totalQ = config?.totalQuestions ?? 50;
  const totalM = config?.finalTotalMarks ?? 100;
  const secCCount = 15;
  const secCMarks = 30;
  const sections = [
    {
      index: '01',
      label: 'Section A · Multiple Choice',
      count: '25 Questions',
      marks: '50 Marks (2 each)',
      detail: 'C11 fundamentals, syntax, data types, operators, arrays, strings, pointers, storage classes, and standard library.',
    },
    {
      index: '02',
      label: 'Section B · Coding Challenges',
      count: '10 Questions',
      marks: '20 Marks (2 each)',
      detail: 'Interactive Monaco C11 editor with isolated GCC execution, stdin/stdout testing, and hidden test-case grading.',
    },
    {
      index: '03',
      label: 'Section C · Output Prediction',
      count: `${secCCount} Questions`,
      marks: `${secCMarks} Marks (2 each)`,
      detail: 'Multiple-choice C11 code snippets testing precedence, loops, division, control flow, static variables, and recursion.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF5] text-[#102C54]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FFFDF5]/95 backdrop-blur-sm border-b border-[#102C54]/10">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => onNavigate('/')}
            className="font-serif text-xl font-bold tracking-tight text-[#102C54] whitespace-nowrap shrink-0 cursor-pointer"
          >
            CodeCraft C
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#102C54]/75">
            <a href="#overview" className="hover:text-[#102C54] transition-colors whitespace-nowrap shrink-0">
              Overview
            </a>
            <a href="#structure" className="hover:text-[#102C54] transition-colors whitespace-nowrap shrink-0">
              Format
            </a>
            <button
              onClick={() => onNavigate('/leaderboard')}
              className="hover:text-[#102C54] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Leaderboard
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              onClick={() => onNavigate('/student-login')}
              className="px-4 py-2 text-xs font-semibold text-[#FFFDF5] bg-[#102C54] hover:bg-[#1B3F72] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Student Login
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="overview" className="border-b border-[#102C54]/10 bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 py-14 lg:py-20">
          <div className="grid lg:grid-cols-12 gap-12 items-stretch">
            {/* Left Primary Editorial Anchor */}
            <div className="lg:col-span-7 flex flex-col justify-between gap-8">
              <div className="space-y-6">
                <InstitutionalLogoStrip config={config} />

                <div className="space-y-4 pt-2">
                  <p className="text-xs font-semibold tracking-[0.14em] text-[#741B35]">
                    Department of Artificial Intelligence and Data Science · Iterators Club
                  </p>
                  <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.5rem] font-bold leading-[1.08] tracking-tight text-[#102C54]">
                    CodeCraft C — From Syntax to Solutions
                  </h1>
                  <p className="text-base sm:text-lg text-[#102C54]/75 leading-relaxed max-w-2xl">
                    The official final-day online C programming competition platform for students of the CodeCraft C
                    Industry Readiness Course at Jansons Institute of Technology (Autonomous), Coimbatore.
                  </p>
                </div>

                {/* Two Clearly Separated Access Modes */}
                <div className="grid sm:grid-cols-2 gap-4 pt-2 max-w-2xl">
                  <button
                    onClick={() => onNavigate('/student-login')}
                    className="group text-left p-5 bg-[#102C54] hover:bg-[#0B1F3D] text-[#FFFDF5] rounded-lg transition-colors cursor-pointer flex flex-col justify-between gap-4 min-h-[126px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-[0.12em] text-[#E8CA82]">
                        Participant Portal
                      </span>
                      <UserCheck className="w-4 h-4 text-[#E8CA82]" />
                    </div>
                    <div>
                      <div className="font-serif text-xl font-bold flex items-center gap-2">
                        Student Login
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                      </div>
                      <p className="text-xs text-[#FFFDF5]/75 mt-1">
                        Register, attend examination, view results, and download certificates.
                      </p>
                    </div>
                  </button>

                  <button
                    onClick={() => onNavigate('/admin-login')}
                    className="group text-left p-5 bg-[#FFFDF5] hover:bg-[#F5F1E3] text-[#102C54] border border-[#102C54]/25 rounded-lg transition-colors cursor-pointer flex flex-col justify-between gap-4 min-h-[126px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-[0.12em] text-[#741B35]">
                        Organizer Console
                      </span>
                      <ShieldCheck className="w-4 h-4 text-[#741B35]" />
                    </div>
                    <div>
                      <div className="font-serif text-xl font-bold flex items-center gap-2">
                        Admin Login
                        <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                      </div>
                      <p className="text-xs text-[#102C54]/70 mt-1">
                        Manage students, {totalQ}-question bank, live exam monitoring, and certificates.
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Architectural Summary Frame */}
            <div className="lg:col-span-5 flex">
              <div className="w-full bg-[#102C54] text-[#FFFDF5] rounded-lg p-8 flex flex-col justify-between border border-[#D5A642]/30">
                <div className="space-y-2 border-b border-[#D5A642]/30 pb-5">
                  <div className="text-xs font-medium tracking-[0.12em] text-[#E8CA82]">
                    Examination Specification
                  </div>
                  <h2 className="font-serif text-2xl font-bold text-[#FFFDF5]">
                    Standard C11 Assessment
                  </h2>
                </div>

                <dl className="divide-y divide-white/10 text-sm my-4">
                  <div className="flex items-center justify-between py-3.5">
                    <dt className="text-[#FFFDF5]/70 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-[#D5A642]" /> Total Questions
                    </dt>
                    <dd className="font-mono font-semibold tabular-nums text-[#FFFDF5]">
                      {config?.totalQuestions ?? 50} compulsory
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-3.5">
                    <dt className="text-[#FFFDF5]/70 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#D5A642]" /> Time Limit
                    </dt>
                    <dd className="font-mono font-semibold tabular-nums text-[#FFFDF5]">
                      {config?.durationMinutes ?? 90} minutes
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-3.5">
                    <dt className="text-[#FFFDF5]/70 flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-[#D5A642]" /> Total Marks
                    </dt>
                    <dd className="font-mono font-semibold tabular-nums text-[#FFFDF5]">
                      {config?.finalTotalMarks ?? 100} marks
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-3.5">
                    <dt className="text-[#FFFDF5]/70 flex items-center gap-2">
                      <Award className="w-4 h-4 text-[#D5A642]" /> Qualifying Threshold
                    </dt>
                    <dd className="font-mono font-semibold tabular-nums text-[#E8CA82]">
                      {config?.passingPercentage ?? 50}.00% (No negative)
                    </dd>
                  </div>
                </dl>

                <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs text-[#FFFDF5]/75">
                  <span>Scheduled Date</span>
                  <span className="font-mono tabular-nums text-[#FFFDF5]">
                    {config?.examDate || 'TBD'} · {config?.startTime || '09:30'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column summary strip below hero split */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-12 mt-12 border-t border-[#102C54]/10">
            <div>
              <div className="font-serif text-3xl font-bold text-[#102C54] tabular-nums">{totalQ}</div>
              <div className="text-xs font-medium text-[#102C54]/65 mt-1">Compulsory Questions</div>
            </div>
            <div>
              <div className="font-serif text-3xl font-bold text-[#741B35] tabular-nums">{config?.durationMinutes ?? 90} min</div>
              <div className="text-xs font-medium text-[#102C54]/65 mt-1">Server-Authoritative Timer</div>
            </div>
            <div>
              <div className="font-serif text-3xl font-bold text-[#102C54] tabular-nums">{totalM}</div>
              <div className="text-xs font-medium text-[#102C54]/65 mt-1">Total Examination Marks</div>
            </div>
            <div>
              <div className="font-serif text-3xl font-bold text-[#741B35] tabular-nums">Dual PDF</div>
              <div className="text-xs font-medium text-[#102C54]/65 mt-1">Participation &amp; Achievement Certificates</div>
            </div>
          </div>
        </div>
      </section>

      {/* Assessment Structure */}
      <section id="structure" className="max-w-7xl mx-auto px-6 lg:px-10 py-16 w-full">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-semibold tracking-[0.14em] text-[#741B35]">Assessment Blueprint</p>
          <h2 className="font-serif text-3xl font-bold text-[#102C54] mt-2">
            Three structured sections testing mastery from syntax to solutions
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-px bg-[#102C54]/12 border border-[#102C54]/12 rounded-lg overflow-hidden">
          {sections.map((s) => (
            <div key={s.index} className="bg-white p-7 flex flex-col justify-between gap-4">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-mono text-xs font-semibold text-[#741B35]">{s.index}.</span>
                <span className="text-xs text-[#102C54]/60 tabular-nums">
                  {s.count} · {s.marks}
                </span>
              </div>
              <div>
                <h3 className="font-serif text-xl font-bold text-[#102C54]">{s.label}</h3>
                <p className="text-sm text-[#102C54]/70 leading-relaxed mt-2">{s.detail}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Score breakdown note */}
        <div className="mt-10 p-6 bg-[#FFFDF5] border border-[#D5A642]/45 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold tracking-[0.12em] text-[#741B35]">
              Direct 100-Mark Scoring
            </div>
            <p className="text-sm text-[#102C54]/80 mt-1">
              Section A (50) + Section B (20) + Section C ({secCMarks}) = {totalM} Marks. Passing threshold: {((totalM * (config?.passingPercentage ?? 50)) / 100)} / {totalM} ({(config?.passingPercentage ?? 50).toFixed(2)}%).
            </p>
          </div>
          <div className="font-mono text-sm font-semibold text-[#102C54] bg-white px-4 py-2.5 border border-[#102C54]/15 rounded-md tabular-nums whitespace-nowrap">
            Total = 50 + 20 + {secCMarks} = {totalM}
          </div>
        </div>
      </section>

      {/* Secondary Quick Links Band */}
      <section className="border-t border-[#102C54]/10 bg-white py-12">
        <div className="max-w-7xl mx-auto px-6 lg:px-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 p-6 border border-[#102C54]/12 rounded-lg">
            <div>
              <h3 className="font-serif text-xl font-bold text-[#102C54]">Official Competition Leaderboard</h3>
              <p className="text-sm text-[#102C54]/70 mt-1.5">
                View finalized rankings, top performers, and average scores once published by the examination administrators.
              </p>
            </div>
            <button
              onClick={() => onNavigate('/leaderboard')}
              className="shrink-0 inline-flex items-center gap-2 text-sm font-semibold text-[#741B35] hover:text-[#102C54] transition-colors cursor-pointer"
            >
              Open Leaderboard <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Clean Institutional Footer */}
      <footer className="mt-auto bg-[#0B1F3D] text-[#FFFDF5]/80 py-8 border-t border-[#D5A642]/30">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <div className="font-serif text-sm font-bold text-[#FFFDF5]">
              CodeCraft C – From Syntax to Solutions
            </div>
            <div className="text-[#FFFDF5]/65 mt-1">
              Department of Artificial Intelligence and Data Science &amp; Iterators Club · Jansons Institute of Technology (Autonomous), Coimbatore
            </div>
          </div>
          <div className="flex items-center gap-6 shrink-0">
            <button onClick={() => onNavigate('/leaderboard')} className="hover:text-[#E8CA82] transition-colors cursor-pointer">
              Leaderboard
            </button>
            <button onClick={() => onNavigate('/admin-login')} className="hover:text-[#E8CA82] transition-colors cursor-pointer">
              Admin
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
