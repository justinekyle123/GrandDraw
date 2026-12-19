import {useState} from 'react';
import {Download, RotateCcw, Trophy} from 'lucide-react';
import type {WinnerRecord} from '../types/raffle';
import {exportWinnersCsv} from '../utils/csv';

interface WinnersLogProps {
  winners: WinnerRecord[];
  onRestoreWinner: (winnerId: string) => void;
  onClearWinners: () => void;
  isDrawRunning: boolean;
}

export function WinnersLog({
  winners,
  onRestoreWinner,
  onClearWinners,
  isDrawRunning,
}: WinnersLogProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <section
      aria-label="Winners Log"
      className="rounded-xl border border-slate-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2.5">
          <Trophy className="h-4 w-4 text-rose-600" />
          <h2 className="font-display text-lg font-bold text-slate-900">Winners Log</h2>
          <span className="text-xs text-slate-500 tabular-nums">
            · {winners.length} {winners.length === 1 ? 'winner' : 'winners'}
          </span>
        </div>

        {winners.length > 0 && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => exportWinnersCsv(winners)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-rose-600" />
              <span>Export CSV</span>
            </button>

            {!confirmClear ? (
              <button
                type="button"
                disabled={isDrawRunning}
                onClick={() => setConfirmClear(true)}
                className="text-xs font-medium text-slate-500 transition-colors hover:text-rose-600 disabled:opacity-50 whitespace-nowrap"
              >
                Reset Draws
              </button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onClearWinners();
                    setConfirmClear(false);
                  }}
                  className="font-semibold text-rose-600 hover:text-rose-700"
                >
                  Confirm reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-slate-500 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {winners.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-sm font-medium text-slate-700">No winners drawn yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Completed 3-second draws appear here with group labels, prizes, and timestamps.
          </p>
        </div>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-2.5 pr-4">#</th>
                <th className="py-2.5 pr-4">Winner</th>
                <th className="py-2.5 pr-4">Group</th>
                <th className="py-2.5 pr-4">Prize / Round</th>
                <th className="py-2.5 pr-4">Ticket</th>
                <th className="py-2.5 pr-4">Time</th>
                <th className="py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {winners.map((winner, index) => {
                const drawOrder = winners.length - index;
                return (
                  <tr key={winner.id} className="transition-colors hover:bg-slate-50">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-400 tabular-nums">
                      {String(drawOrder).padStart(2, '0')}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-900">{winner.name}</div>
                      {winner.detail && (
                        <div className="text-xs text-slate-500">{winner.detail}</div>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-slate-700">
                      {winner.groupName}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium text-rose-600">{winner.prize}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-500 tabular-nums">
                      {winner.ticketNumber}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-500 tabular-nums">
                      {new Date(winner.drawnAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        disabled={isDrawRunning}
                        onClick={() => onRestoreWinner(winner.id)}
                        title="Remove from winners and return to eligible pool"
                        className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 whitespace-nowrap"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Restore</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
