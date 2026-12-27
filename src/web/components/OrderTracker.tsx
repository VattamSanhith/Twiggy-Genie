import React from 'react';
import { Check, FastForward, MapPin, XCircle, Bike } from 'lucide-react';
import { ORDER_LIFECYCLE, type Order } from '../../shared/types';

const LABELS: Record<string, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

interface OrderTrackerProps {
  order: Order;
  compact?: boolean;
  onAdvance?: (orderId: string) => void;
  onCancel?: (orderId: string) => void;
}

export const OrderTracker: React.FC<OrderTrackerProps> = ({ order, compact, onAdvance, onCancel }) => {
  const isCancelled = order.status === 'CANCELLED';
  const isDelivered = order.status === 'DELIVERED';
  const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
  const canCancel = order.status === 'PLACED' || order.status === 'ACCEPTED';

  return (
    <div className="bg-white border border-[#E8E2D8] rounded-2xl p-4 shadow-xs animate-in">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold text-[#181512]">{order.id}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                isCancelled
                  ? 'bg-red-100 text-red-700'
                  : isDelivered
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-orange-100 text-[#E0460E]'
              }`}
            >
              {LABELS[order.status] ?? order.status}
            </span>
          </div>
          <div className="text-sm font-bold text-[#181512] mt-0.5">{order.restaurant_name}</div>
          <div className="text-xs text-[#6E655C] flex items-center gap-1 mt-0.5">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{order.delivery_address}</span>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-sm font-extrabold text-[#181512]">₹{order.total}</div>
          {!isCancelled && !isDelivered && (
            <div className="text-[11px] font-semibold text-[#FF5A1F] flex items-center justify-end gap-1 mt-0.5">
              <Bike className="w-3 h-3" /> ~{order.eta_minutes} min
            </div>
          )}
        </div>
      </div>

      {!isCancelled && (
        <div className="my-3">
          <div className="grid grid-cols-5 gap-1">
            {ORDER_LIFECYCLE.map((step, idx) => {
              const done = idx <= currentIdx;
              const active = idx === currentIdx && !isDelivered;
              return (
                <div key={step} className="flex flex-col items-center gap-1.5">
                  <div className="w-full flex items-center">
                    <div
                      className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${
                        done ? 'bg-[#FF5A1F]' : 'bg-[#ECE6DC]'
                      } ${active ? 'animate-pulse' : ''}`}
                    />
                  </div>
                  <div className="flex items-center gap-0.5">
                    {done && idx < currentIdx && <Check className="w-2.5 h-2.5 text-emerald-600" />}
                    <span
                      className={`text-[9px] font-semibold text-center leading-tight ${
                        active ? 'text-[#FF5A1F]' : done ? 'text-[#181512]' : 'text-[#9B9186]'
                      }`}
                    >
                      {LABELS[step]}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!compact && (
        <div className="text-xs text-[#6E655C] bg-[#FAF8F5] rounded-xl px-3 py-2 mb-3">
          {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
        </div>
      )}

      {(!isCancelled && !isDelivered) && (onAdvance || onCancel) && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0EBE3]">
          {onAdvance ? (
            <button
              type="button"
              onClick={() => onAdvance(order.id)}
              className="text-[11px] font-semibold text-[#181512] bg-[#F3EFE8] hover:bg-[#E8E1D5] px-2.5 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition"
            >
              <FastForward className="w-3 h-3" /> Advance Status
            </button>
          ) : (
            <div />
          )}
          {canCancel && onCancel && (
            <button
              type="button"
              onClick={() => onCancel(order.id)}
              className="text-[11px] font-semibold text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition"
            >
              <XCircle className="w-3 h-3" /> Cancel
            </button>
          )}
        </div>
      )}
    </div>
  );
};
