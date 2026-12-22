import { useEffect, useState } from 'react';
import { ArrowLeft, Award, Trophy } from 'lucide-react';
import { apiFetch } from '../services/api.ts';
import { LeaderboardEntry } from '../types.ts';

interface PublicLeaderboardPageProps {
  onNavigate: (route: string) => void;
}

export function PublicLeaderboardPage({ onNavigate }: PublicLeaderboardPageProps) {
  const [loading, setLoading] = useState(true);
  const [published, setPublished] = useState(false);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [stats, setStats] = useState<{ totalParticipants: number; highestScore: number; averageScore: number } | null>(null);

  useEffect(() => {
    apiFetch<{
      published: boolean;
      entries: LeaderboardEntry[];
      stats: { totalParticipants: number; highestScore: number; averageScore: number } | null;
    }>('/api/public/leaderboard')
      .then((res) => {
        setPublished(res.published);
        setEntries(res.entries || []);
        setStats(res.stats);
      })
      .finally(() => setLoading(false));
  }, []);

  const topTen = entries.slice(0, 10);

  return (
    <div className="min-h-screen bg-[#FFFDF5] flex flex-col">
      <header className="bg-white border-b border-[#102C54]/10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <button
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#102C54]/75 hover:text-[#102C54] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </button>
          <span className="font-serif text-lg font-bold text-[#102C54]">Leaderboard</span>
          <button
            onClick={() => onNavigate('/student-login')}
            className="text-xs font-semibold text-[#102C54] hover:underline cursor-pointer"
          >
            Student Login
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12">
        <div className="mb-8">
          <p className="text-xs font-semibold tracking-[0.14em] text-[#741B35]">Finalized Standings</p>
          <h1 className="font-serif text-3xl font-bold text-[#102C54] mt-1">
            CodeCraft C Competition Leaderboard
          </h1>
          <p className="text-sm text-[#102C54]/70 mt-1">
            Ranked by normalized final score out of 100. Ties are broken by earlier submission timestamp.
          </p>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-[#102C54]/60">Loading leaderboard...</div>
        ) : !published ? (
          <div className="p-12 bg-white border border-[#102C54]/12 rounded-lg text-center">
            <Trophy className="w-8 h-8 text-[#D5A642] mx-auto mb-3" />
            <h2 className="font-serif text-xl font-bold text-[#102C54]">Leaderboard Not Yet Published</h2>
            <p className="text-sm text-[#102C54]/65 mt-2 max-w-md mx-auto">
              The competition administrators will publish finalized rankings once all submissions have been reviewed.
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {stats && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
                  <div className="text-xs text-[#102C54]/60">Finalized Participants</div>
                  <div className="font-serif text-3xl font-bold text-[#102C54] tabular-nums mt-1">
                    {stats.totalParticipants}
                  </div>
                </div>
                <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
                  <div className="text-xs text-[#102C54]/60">Highest Final Score</div>
                  <div className="font-serif text-3xl font-bold text-[#741B35] tabular-nums mt-1">
                    {stats.highestScore.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white border border-[#102C54]/12 rounded-lg p-5">
                  <div className="text-xs text-[#102C54]/60">Average Final Score</div>
                  <div className="font-serif text-3xl font-bold text-[#102C54] tabular-nums mt-1">
                    {stats.averageScore.toFixed(2)}
                  </div>
                </div>
              </div>
            )}

            {topTen.length > 0 && (
              <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-[#102C54]/10 flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#D5A642]" />
                  <h2 className="font-serif text-lg font-bold text-[#102C54]">Top 10 Performers</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#FFFDF5] text-[#102C54]/65 text-xs border-b border-[#102C54]/10">
                      <tr>
                        <th className="py-3 px-5 text-left font-semibold">Rank</th>
                        <th className="py-3 px-5 text-left font-semibold">Student Name</th>
                        <th className="py-3 px-5 text-left font-semibold">Register Number</th>
                        <th className="py-3 px-5 text-right font-semibold">Final Score</th>
                        <th className="py-3 px-5 text-right font-semibold">Submitted At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#102C54]/8">
                      {topTen.map((row) => (
                        <tr key={row.registerNumber} className="hover:bg-[#FFFDF5]/70">
                          <td className="py-3 px-5 font-mono font-semibold tabular-nums text-[#741B35]">
                            #{row.rank}
                          </td>
                          <td className="py-3 px-5 font-medium text-[#102C54]">{row.studentName}</td>
                          <td className="py-3 px-5 font-mono text-xs text-[#102C54]/75">{row.registerNumber}</td>
                          <td className="py-3 px-5 text-right font-mono font-semibold tabular-nums text-[#102C54]">
                            {row.finalScore.toFixed(2)} / 100
                          </td>
                          <td className="py-3 px-5 text-right text-xs text-[#102C54]/65 tabular-nums">
                            {new Date(row.submittedAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {entries.length > 10 && (
              <div className="bg-white border border-[#102C54]/12 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-[#102C54]/10">
                  <h2 className="font-serif text-lg font-bold text-[#102C54]">Complete Participant Standings</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#FFFDF5] text-[#102C54]/65 text-xs border-b border-[#102C54]/10">
                      <tr>
                        <th className="py-3 px-5 text-left font-semibold">Rank</th>
                        <th className="py-3 px-5 text-left font-semibold">Student Name</th>
                        <th className="py-3 px-5 text-left font-semibold">Register Number</th>
                        <th className="py-3 px-5 text-right font-semibold">Final Score</th>
                        <th className="py-3 px-5 text-right font-semibold">Submitted At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#102C54]/8">
                      {entries.map((row) => (
                        <tr key={`${row.rank}-${row.registerNumber}`}>
                          <td className="py-2.5 px-5 font-mono tabular-nums text-[#102C54]/75">#{row.rank}</td>
                          <td className="py-2.5 px-5 text-[#102C54]">{row.studentName}</td>
                          <td className="py-2.5 px-5 font-mono text-xs text-[#102C54]/70">{row.registerNumber}</td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums text-[#102C54]">
                            {row.finalScore.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-5 text-right text-xs text-[#102C54]/65 tabular-nums">
                            {new Date(row.submittedAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
