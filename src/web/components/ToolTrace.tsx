import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, CheckCircle2, Wrench, Clock } from 'lucide-react';
import type { ToolTraceEvent } from '../../shared/types';

export const ToolTraceList: React.FC<{ calls: ToolTraceEvent[] }> = ({ calls }) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  if (!calls || calls.length === 0) return null;

  return (
    <div className="mb-2.5 flex flex-col gap-1.5">
      {calls.map((tc) => {
        const isOpen = !!expanded[tc.id];
        const isPending = tc.ok === undefined;
        const isBlocked = !!tc.blocked;
        return (
          <div
            key={tc.id}
            className={`rounded-xl border text-xs overflow-hidden transition ${
              isBlocked
                ? 'bg-red-50/70 border-red-200'
                : isPending
                ? 'bg-amber-50/70 border-amber-200'
                : 'bg-[#F6F3ED] border-[#E6DFD3]'
            }`}
          >
            <button
              type="button"
              onClick={() => setExpanded((p) => ({ ...p, [tc.id]: !p[tc.id] }))}
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-black/[0.02]"
            >
              <div className="flex items-center gap-2 min-w-0">
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8C8276] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#8C8276] shrink-0" />
                )}
                {isBlocked ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />
                ) : isPending ? (
                  <Wrench className="w-3.5 h-3.5 text-amber-600 shrink-0 animate-pulse" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                )}
                <code className="font-mono font-semibold text-[#181512] shrink-0">{tc.name}</code>
                {tc.summary && (
                  <span className={`truncate ${isBlocked ? 'text-red-700 font-medium' : 'text-[#6E655C]'}`}>
                    {tc.summary}
                  </span>
                )}
              </div>
              {tc.duration_ms !== undefined && (
                <span className="flex items-center gap-0.5 text-[10px] font-mono text-[#8C8276] shrink-0">
                  <Clock className="w-3 h-3" />
                  {tc.duration_ms}ms
                </span>
              )}
            </button>
            {isOpen && (
              <div className="px-3 py-2 border-t border-[#E6DFD3]/70 bg-white/80 space-y-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wider font-bold text-[#8C8276] mb-0.5">Arguments</div>
                  <pre className="text-[11px] font-mono text-[#3D362F] overflow-x-auto bg-[#FAF8F5] rounded-lg p-2 border border-[#EBE5DB]">
                    {JSON.stringify(tc.args, null, 2)}
                  </pre>
                </div>
                {tc.result !== undefined && (
                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-bold text-[#8C8276] mb-0.5">Result</div>
                    <pre className="text-[11px] font-mono text-[#3D362F] overflow-x-auto max-h-56 bg-[#FAF8F5] rounded-lg p-2 border border-[#EBE5DB]">
                      {JSON.stringify(tc.result, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
