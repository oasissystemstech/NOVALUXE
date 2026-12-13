import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Download,
  ExternalLink,
  FlaskConical,
  MapPin,
  Phone,
  Printer,
  RotateCcw,
  X
} from 'lucide-react';
import { Order, SiteSettings } from '../types';
import { formatPosAmount } from '../lib/posUtils';

interface PosReceiptModalProps {
  receipt: Order;
  settings: SiteSettings;
  isDemoReceipt: boolean;
  canSuperviseSales: boolean;
  isVerifyingPayment: boolean;
  voidError: string | null;
  onClose: () => void;
  onVerifyPayment: (order: Order) => void;
  onRequestVoid: (order: Order) => void;
  onRequestRefund: (order: Order) => void;
}

// Standard Code 39 bar patterns (9 elements: alternating bar/space, 'w' = 3u, 'n' = 1u)
const CODE39_PATTERNS: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  '*': 'nwnnwnwnn'
};

function sanitizeBarcodeText(raw: string): string {
  const cleaned = (raw || 'NVL000000')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 18);
  return cleaned || 'NVL000000';
}

function buildCode39Bars(code: string): { rects: Array<{ x: number; w: number }>; totalWidth: number } {
  const encoded = `*${code}*`;
  const quietZone = 8;
  let cursor = quietZone;
  const rects: Array<{ x: number; w: number }> = [];

  for (let c = 0; c < encoded.length; c++) {
    const pattern = CODE39_PATTERNS[encoded[c]] || CODE39_PATTERNS['0'];
    for (let i = 0; i < pattern.length; i++) {
      const width = pattern[i] === 'w' ? 2.6 : 1;
      if (i % 2 === 0) {
        rects.push({ x: cursor, w: width });
      }
      cursor += width;
    }
    // Narrow inter-character gap
    cursor += 1;
  }

  return { rects, totalWidth: cursor + quietZone };
}

function formatReceiptDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleString('en-US', { month: 'short' });
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

function formatReceiptTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function formatShortCashierName(staffName?: string, staffEmail?: string): string {
  const raw = (staffName || '').trim();
  if (raw && !raw.includes('@')) {
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
    }
    return parts[0];
  }
  const emailLocal = (staffEmail || raw || 'Store Staff').split('@')[0];
  return emailLocal.length > 16 ? `${emailLocal.slice(0, 15)}…` : emailLocal;
}

const ReceiptBrandHeaderSvg: React.FC = () => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 340 86"
      className="w-full max-w-[266px] h-auto mx-auto block"
      role="img"
      aria-label="NOVALUXE by Sennel"
    >
      <defs>
        <linearGradient id={`crownGrad-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#8B1696" />
          <stop offset="32%" stopColor="#B83B92" />
          <stop offset="62%" stopColor="#E9B93B" />
          <stop offset="100%" stopColor="#C48814" />
        </linearGradient>
        <linearGradient id={`crownBand-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#5D0E69" />
          <stop offset="45%" stopColor="#8B2D74" />
          <stop offset="80%" stopColor="#D69E2E" />
          <stop offset="100%" stopColor="#9C6B0D" />
        </linearGradient>
        <linearGradient id={`wordGrad-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#6D107A" />
          <stop offset="42%" stopColor="#7C1D86" />
          <stop offset="68%" stopColor="#B26925" />
          <stop offset="100%" stopColor="#E1AB2C" />
        </linearGradient>
        <linearGradient id={`sennelGrad-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#D9A326" />
          <stop offset="60%" stopColor="#B67F14" />
          <stop offset="100%" stopColor="#98650A" />
        </linearGradient>
      </defs>

      {/* Crown Emblem centered above NOVALUXE */}
      <g transform="translate(88, 3)">
        <path
          d="M11 32 L5 13 L21 22 L33 6 L45 22 L61 13 L55 32 Z"
          fill={`url(#crownGrad-${uid})`}
          stroke="#4A0A52"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
        {/* Crown jewel spheres */}
        <circle cx="5" cy="11.5" r="2.6" fill="#A02096" stroke="#530B5C" strokeWidth="0.6" />
        <circle cx="33" cy="4.2" r="3.1" fill="#F0B93A" stroke="#7A4F09" strokeWidth="0.6" />
        <circle cx="61" cy="11.5" r="2.6" fill="#E4A825" stroke="#7A4F09" strokeWidth="0.6" />
        {/* Inner crown highlight */}
        <path d="M18 27 L33 12 L48 27" fill="none" stroke="#FFF4CC" strokeWidth="0.9" opacity="0.55" />
        {/* Crown base band */}
        <rect x="10" y="31.5" width="46" height="4.8" rx="2.2" fill={`url(#crownBand-${uid})`} />
      </g>

      {/* NOVALUXE bold wordmark */}
      <text
        x="118"
        y="74"
        textAnchor="middle"
        fill={`url(#wordGrad-${uid})`}
        stroke="#460B4E"
        strokeWidth="0.45"
        fontFamily="'Plus Jakarta Sans', 'Outfit', sans-serif"
        fontSize="36"
        fontWeight="900"
        letterSpacing="0.5"
      >
        NOVALUXE
      </text>

      {/* Vertical purple separator */}
      <line x1="227" y1="43" x2="227" y2="80" stroke="#660B6D" strokeWidth="1.6" />

      {/* by Sennel */}
      <text
        x="236"
        y="72"
        textAnchor="start"
        fill={`url(#sennelGrad-${uid})`}
        fontFamily="'Plus Jakarta Sans', 'DM Sans', sans-serif"
        fontSize="21.5"
        fontWeight="700"
        letterSpacing="-0.3"
      >
        by Sennel
      </text>
    </svg>
  );
};

const ReceiptPaper: React.FC<{
  receipt: Order;
  settings: SiteSettings;
  isDemoReceipt: boolean;
  isPrintClone?: boolean;
}> = ({ receipt, settings, isDemoReceipt, isPrintClone = false }) => {
  const isCompactList = receipt.items.length >= 6;
  const isVeryCompactList = receipt.items.length >= 10;
  const barcodeCode = useMemo(
    () => sanitizeBarcodeText(receipt.orderReference),
    [receipt.orderReference]
  );
  const { rects: barcodeRects, totalWidth: barcodeWidth } = useMemo(
    () => buildCode39Bars(barcodeCode),
    [barcodeCode]
  );

  const primaryPhone = settings.phoneNumbers?.[0]?.trim() || '+231 8898 16747';
  const secondaryPhone = settings.phoneNumbers?.[1]?.trim() || '+231 88 611 7880';
  const whatsappNumber = settings.whatsapp?.trim() || '+1 (605) 941-3997';
  const socialHandle = 'SENNEL_BBM';
  const shortAddress = 'GSA ROAD, NEAR ELWA ROUNDABOUT';

  const discountAmt = Number(receipt.discountAmount || 0);
  const amountPaid = Number(receipt.amountTendered ?? receipt.totalAmount);
  const changeAmt = Math.max(0, Number(receipt.changeDue || 0));
  const isCash = (receipt.paymentMethod || 'Cash') === 'Cash';
  const isLrd = receipt.currency === 'LRD';

  const hasCustomCustomer =
    Boolean(receipt.customerName) &&
    receipt.customerName.trim().toLowerCase() !== 'walk-in customer' &&
    receipt.customerName.trim().toLowerCase() !== 'walk-in';

  return (
    <div
      id={isPrintClone ? undefined : 'novaluxe-pos-receipt'}
      className="novaluxe-receipt-paper relative w-[302px] max-w-full bg-white text-[#141018] select-text font-sans"
      style={{
        padding: isVeryCompactList ? '10px 10px 12px 10px' : '12px 12px 14px 12px'
      }}
    >
      {/* Subtle top-lip cast shadow when emerging from printer slot (screen only) */}
      {!isPrintClone && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-4 bg-gradient-to-b from-black/15 via-black/[0.04] to-transparent no-print"
        />
      )}

      {/* Demo or Void/Refund High-Contrast Banner (only when applicable) */}
      {isDemoReceipt && (
        <div className="mb-2 px-2 py-1 rounded border border-dashed border-amber-600 bg-amber-50 text-amber-950 text-center">
          <p className="text-[8.5px] font-extrabold uppercase tracking-wider leading-tight">
            DEMO RECEIPT — NOT A LIVE SALE
          </p>
        </div>
      )}

      {(receipt.orderStatus === 'Voided' || receipt.orderStatus === 'Refunded') && (
        <div className="mb-2 px-2 py-1 rounded border border-red-600 bg-red-50 text-red-900 text-center">
          <p className="text-[8.5px] font-extrabold uppercase tracking-wider leading-tight">
            {receipt.orderStatus.toUpperCase()} RECEIPT · STOCK RESTORED
          </p>
          {receipt.voidReason && (
            <p className="text-[7.5px] leading-tight mt-0.5 truncate">
              Reason: {receipt.voidReason}
            </p>
          )}
        </div>
      )}

      {/* 1. Brand Logo Header matching artwork */}
      <div className="text-center">
        <ReceiptBrandHeaderSvg />
        <p className="mt-1 text-[6.8px] font-extrabold tracking-[0.045em] text-[#17121C] uppercase leading-[1.35]">
          COSMETICS • BEAUTY PRODUCTS • SKINCARE ESSENTIALS
        </p>
        <p className="text-[6.8px] font-extrabold tracking-[0.045em] text-[#17121C] uppercase leading-[1.35]">
          100% HUMAN DONOR HAIR • NAILS • COLOGNES
        </p>
      </div>

      {/* 2. SALES RECEIPT Divider Title */}
      <div className="my-2 flex items-center gap-2">
        <div className="h-[1.25px] flex-1 bg-[#660B6D]" />
        <h2 className="font-sans text-[12.5px] font-extrabold italic tracking-[0.04em] text-[#660B6D] uppercase leading-none whitespace-nowrap">
          SALES RECEIPT
        </h2>
        <div className="h-[1.25px] flex-1 bg-[#660B6D]" />
      </div>

      {/* 3. Two-Column Metadata Grid with Purple Vertical Divider */}
      <div className="grid grid-cols-[1.15fr_auto_1fr] gap-x-2 items-stretch text-[8.5px] leading-[1.45] mb-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-baseline gap-1">
            <span className="text-[#2E2635] shrink-0">Receipt No:</span>
            <span className="font-extrabold text-[#141018] tabular-nums truncate">
              {receipt.orderReference}
            </span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[#2E2635] shrink-0">Date:</span>
            <span className="font-extrabold text-[#141018] tabular-nums">
              {formatReceiptDate(receipt.createdAt)}
            </span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[#2E2635] shrink-0">Time:</span>
            <span className="font-extrabold text-[#141018] tabular-nums">
              {formatReceiptTime(receipt.createdAt)}
            </span>
          </div>
        </div>

        <div className="w-[1px] bg-[#660B6D]/70 my-0.5" aria-hidden="true" />

        <div className="space-y-0.5 min-w-0">
          <div className="flex items-baseline gap-1">
            <span className="text-[#2E2635] shrink-0">Cashier:</span>
            <span className="font-extrabold text-[#141018] truncate">
              {formatShortCashierName(receipt.staffName, receipt.staffEmail)}
            </span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-[#2E2635] shrink-0">Payment:</span>
            <span className="font-extrabold text-[#141018] truncate">
              {receipt.paymentMethod || 'Cash'}
            </span>
          </div>
          {hasCustomCustomer ? (
            <div className="flex items-baseline gap-1">
              <span className="text-[#2E2635] shrink-0">Customer:</span>
              <span className="font-bold text-[#141018] truncate">{receipt.customerName}</span>
            </div>
          ) : receipt.paymentStatus !== 'Paid' ? (
            <div className="flex items-baseline gap-1">
              <span className="text-[#2E2635] shrink-0">Status:</span>
              <span className="font-bold text-[#660B6D] truncate">{receipt.paymentStatus}</span>
            </div>
          ) : null}
        </div>
      </div>

      {/* 4. Itemized Table with Deep Royal Purple Rounded Header */}
      <div className="w-full">
        <div
          className={`grid ${
            isLrd
              ? 'grid-cols-[14px_1fr_18px_54px_58px]'
              : 'grid-cols-[14px_1fr_20px_46px_50px]'
          } items-center bg-[#660B6D] text-white rounded-[5px] px-1.5 py-1 text-[8px] font-bold tracking-[0.01em]`}
        >
          <span>#</span>
          <span>Item Description</span>
          <span className="text-center">Qty</span>
          <span className="text-right">Unit Price</span>
          <span className="text-right">Amount</span>
        </div>

        <div className="divide-y divide-[#D3CBD8] border-b border-[#660B6D]">
          {receipt.items.map((item, idx) => (
            <div
              key={item.id || `${item.productId}-${idx}`}
              className={`grid ${
                isLrd
                  ? 'grid-cols-[14px_1fr_18px_54px_58px]'
                  : 'grid-cols-[14px_1fr_20px_46px_50px]'
              } items-start px-1.5 ${
                isVeryCompactList ? 'py-1' : isCompactList ? 'py-1.5' : 'py-2'
              } text-[8.5px] leading-[1.28]`}
            >
              <span className="font-bold text-[#141018] tabular-nums">{idx + 1}</span>
              <div className="pr-1 min-w-0">
                <p className="font-bold text-[#141018] break-words leading-[1.22]">
                  {item.productName}
                </p>
                {item.selectedVariant && (
                  <p className="text-[7.5px] italic text-[#3A3142] leading-[1.2] mt-0.5">
                    ({item.selectedVariant})
                  </p>
                )}
              </div>
              <span className="text-center font-semibold text-[#141018] tabular-nums">
                {item.quantity}
              </span>
              <span className="text-right font-medium text-[#1F1A24] tabular-nums whitespace-nowrap">
                {formatPosAmount(item.unitPrice, receipt.currency)}
              </span>
              <span className="text-right font-extrabold text-[#141018] tabular-nums whitespace-nowrap">
                {formatPosAmount(item.subtotal, receipt.currency)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 5. Totals Block (Artwork Purple Total Pill + Soft Lavender Change Bar) */}
      <div className={`mt-2 ml-auto ${isLrd ? 'w-[78%]' : 'w-[70%]'} space-y-1 text-[9px]`}>
        <div className="flex items-center justify-between px-2">
          <span className="font-semibold text-[#231D29]">Subtotal:</span>
          <span className="font-extrabold text-[#141018] tabular-nums">
            {formatPosAmount(receipt.subtotal, receipt.currency)}
          </span>
        </div>

        {discountAmt > 0 && (
          <div className="flex items-center justify-between px-2">
            <span className="font-semibold text-[#231D29] truncate pr-1">
              Discount{receipt.discountReason ? ` (${receipt.discountReason})` : ''}:
            </span>
            <span className="font-extrabold text-[#141018] tabular-nums shrink-0">
              -{formatPosAmount(discountAmt, receipt.currency)}
            </span>
          </div>
        )}

        {/* Solid Purple Total Highlight Bar */}
        <div className="flex items-center justify-between rounded-[5px] bg-[#660B6D] text-white px-2.5 py-1 text-[10.5px] font-extrabold">
          <span>Total:</span>
          <span className="tabular-nums">
            {formatPosAmount(receipt.totalAmount, receipt.currency)}
          </span>
        </div>

        <div className="flex items-center justify-between px-2 pt-0.5">
          <span className="font-semibold text-[#231D29]">
            {isCash ? 'Amount Paid:' : `${receipt.paymentMethod}:`}
          </span>
          <span className="font-extrabold text-[#141018] tabular-nums">
            {formatPosAmount(amountPaid, receipt.currency)}
          </span>
        </div>

        {/* Soft Lavender Change Bar (shown for Cash or whenever change > 0) */}
        {(isCash || changeAmt > 0) && (
          <div className="flex items-center justify-between rounded-[5px] bg-[#E9D8EE] text-[#5B0B62] px-2.5 py-1 text-[10px] font-extrabold">
            <span>Change:</span>
            <span className="tabular-nums">
              {formatPosAmount(changeAmt, receipt.currency)}
            </span>
          </div>
        )}

        {/* Optional compact FX / Payment Ref line */}
        {isLrd && receipt.exchangeRateLrd && (
          <p className="text-right px-2 text-[7px] text-[#4E4457] tabular-nums">
            FX: 1 USD = {Number(receipt.exchangeRateLrd).toLocaleString()} LRD
            {receipt.baseTotalUsd !== undefined ? ` · USD Eq: $${Number(receipt.baseTotalUsd).toFixed(2)}` : ''}
          </p>
        )}
        {receipt.paymentReference && (
          <p className="text-right px-2 text-[7px] font-mono text-[#4E4457] truncate">
            Ref: {receipt.paymentReference}
          </p>
        )}
      </div>

      {/* 6. Signature Thank You & Contact Footer */}
      <div className="mt-2.5 pt-2 border-t border-[#660B6D] text-center">
        {/* Calligraphic "Thank You" with Gold Accent Rays & Swoosh */}
        <div className="relative inline-flex items-center justify-center gap-1.5">
          {/* Left gold accent rays */}
          <svg viewBox="0 0 18 14" className="w-3.5 h-3 shrink-0" aria-hidden="true">
            <path d="M16 4 L4 2" stroke="#D9A326" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M15 10 L2 11.5" stroke="#D9A326" strokeWidth="2.1" strokeLinecap="round" />
          </svg>

          <div className="relative flex flex-col items-center">
            <span className="font-receipt-script text-[29px] leading-[0.95] text-[#660B6D] px-1">
              Thank You
            </span>
            <svg viewBox="0 0 120 8" className="w-[82px] h-1.5 -mt-0.5" aria-hidden="true">
              <path
                d="M4 6 Q60 0.5 116 4.5"
                fill="none"
                stroke="#D9A326"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
          </div>

          {/* Right gold accent rays */}
          <svg viewBox="0 0 18 14" className="w-3.5 h-3 shrink-0" aria-hidden="true">
            <path d="M2 4 L14 2" stroke="#D9A326" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M3 10 L16 11.5" stroke="#D9A326" strokeWidth="2.1" strokeLinecap="round" />
          </svg>
        </div>

        <p className="mt-1 text-[8px] font-extrabold tracking-[0.13em] text-[#5B0B62] uppercase">
          FOR DOING BUSINESS WITH US!
        </p>

        {/* Contact Row 1: Two Liberia Phone Numbers */}
        <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[7.8px] font-extrabold text-[#16111B] tabular-nums flex-wrap">
          <span className="inline-flex items-center gap-1">
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#660B6D] text-white shrink-0">
              <Phone className="w-2 h-2" />
            </span>
            <span>{primaryPhone}</span>
          </span>
          <span className="text-[#660B6D] font-normal" aria-hidden="true">|</span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#660B6D] text-white shrink-0">
              <Phone className="w-2 h-2" />
            </span>
            <span>{secondaryPhone}</span>
          </span>
        </div>

        {/* Contact Row 2: WhatsApp */}
        <div className="mt-1 flex items-center justify-center gap-1 text-[8px] font-extrabold text-[#16111B] tabular-nums">
          <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#22A84A] text-white shrink-0">
            <svg viewBox="0 0 24 24" className="w-2.5 h-2.5 fill-current" aria-hidden="true">
              <path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.7.9-.9 1.1-.2.2-.3.2-.6.1-1.6-.8-2.7-1.4-3.7-3.2-.3-.5.3-.5.8-1.5.1-.2 0-.4 0-.5-.1-.1-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3 1.8.8 2.5.8 3.4.7.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3z" />
            </svg>
          </span>
          <span>{whatsappNumber}</span>
        </div>

        {/* Contact Row 3: Social Handle + Location */}
        <div className="mt-1 flex items-center justify-center gap-1.5 text-[7px] font-extrabold text-[#16111B] flex-wrap">
          <span className="inline-flex items-center gap-0.5">
            {/* Instagram mini badge */}
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white">
              <svg viewBox="0 0 24 24" className="w-2 h-2 fill-none stroke-current" strokeWidth="2.4" aria-hidden="true">
                <rect x="4" y="4" width="16" height="16" rx="4" />
                <circle cx="12" cy="12" r="3.5" />
              </svg>
            </span>
            {/* Facebook mini badge */}
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#1877F2] text-white">
              <svg viewBox="0 0 24 24" className="w-2 h-2 fill-current" aria-hidden="true">
                <path d="M14 9h3V6h-3c-2.2 0-4 1.8-4 4v2H7v3h3v6h3v-6h3l1-3h-4v-2c0-.6.4-1 1-1z" />
              </svg>
            </span>
            {/* TikTok mini badge */}
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#111111] text-white">
              <svg viewBox="0 0 24 24" className="w-2 h-2 fill-current" aria-hidden="true">
                <path d="M16.6 5.8A4.2 4.2 0 0 1 15 2.5h-2.8v12.1a2.3 2.3 0 1 1-1.6-2.2V9.5a5.1 5.1 0 1 0 4.4 5.1V8.4a7 7 0 0 0 4 1.3V6.9a4.2 4.2 0 0 1-2.4-1.1z" />
              </svg>
            </span>
            <span className="ml-0.5 tracking-tight">{socialHandle}</span>
          </span>

          <span className="text-[#660B6D] font-normal" aria-hidden="true">|</span>

          <span className="inline-flex items-center gap-0.5 text-[#5B0B62]">
            <MapPin className="w-2.5 h-2.5 shrink-0 fill-[#660B6D] text-white" />
            <span className="tracking-tight">{shortAddress}</span>
          </span>
        </div>

        {/* 7. Crisp Scannable Code 39 Barcode */}
        <div className="mt-2 flex flex-col items-center">
          <svg
            viewBox={`0 0 ${barcodeWidth} 32`}
            className="w-[186px] h-[28px] block"
            shapeRendering="crispEdges"
            role="img"
            aria-label={`Receipt barcode ${barcodeCode}`}
          >
            <rect x="0" y="0" width={barcodeWidth} height="32" fill="#FFFFFF" />
            {barcodeRects.map((bar, i) => (
              <rect key={i} x={bar.x} y="1" width={bar.w} height="30" fill="#000000" />
            ))}
          </svg>
          <p className="mt-0.5 text-[7.5px] font-mono font-semibold tracking-[0.14em] text-[#141018]">
            {barcodeCode}
          </p>
        </div>
      </div>

      {/* Scalloped / serrated tear-off edge on screen preview (inspired by thermal roll concept) */}
      {!isPrintClone && (
        <div
          aria-hidden="true"
          className="no-print absolute left-0 right-0 -bottom-[7px] h-[8px] overflow-hidden pointer-events-none"
        >
          <svg
            viewBox="0 0 302 8"
            preserveAspectRatio="none"
            className="w-full h-full block"
          >
            <path
              d="M0 0 H302 V2 Q297 8 292 2 Q287 8 282 2 Q277 8 272 2 Q267 8 262 2 Q257 8 252 2 Q247 8 242 2 Q237 8 232 2 Q227 8 222 2 Q217 8 212 2 Q207 8 202 2 Q197 8 192 2 Q187 8 182 2 Q177 8 172 2 Q167 8 162 2 Q157 8 152 2 Q147 8 142 2 Q137 8 132 2 Q127 8 122 2 Q117 8 112 2 Q107 8 102 2 Q97 8 92 2 Q87 8 82 2 Q77 8 72 2 Q67 8 62 2 Q57 8 52 2 Q47 8 42 2 Q37 8 32 2 Q27 8 22 2 Q17 8 12 2 Q7 8 2 2 L0 2 Z"
              fill="#FFFFFF"
            />
          </svg>
        </div>
      )}
    </div>
  );
};

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function thermalFeedEase(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const smooth = 1 - Math.pow(1 - clamped, 2.1);
  const microStep = Math.sin(clamped * Math.PI * 12) * 0.007 * (1 - clamped);
  return Math.max(0, Math.min(1, smooth + microStep));
}

function buildStandalonePrintableHtml(receiptPaperHtml: string, orderReference: string): string {
  const headStyles: string[] = [];

  if (typeof document !== 'undefined') {
    const styleNodes = document.head.querySelectorAll('link[rel="stylesheet"], style');
    styleNodes.forEach(node => {
      if (node.tagName === 'LINK') {
        const href = (node as HTMLLinkElement).href;
        if (href && (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('/'))) {
          headStyles.push(`<link rel="stylesheet" href="${escapeHtmlText(href)}" />`);
        }
      } else if (node.tagName === 'STYLE') {
        headStyles.push(`<style>${node.textContent || ''}</style>`);
      }
    });
  }

  const safeRef = escapeHtmlText(orderReference || 'POS-RECEIPT');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NOVALUXE Sales Receipt - ${safeRef}</title>
    ${headStyles.join('\n    ')}
    <style>
      @page {
        size: 80mm auto;
        margin: 0;
      }
      html, body {
        margin: 0;
        padding: 0;
        background: #1A1622;
        color: #141018;
        min-height: 100vh;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .standalone-toolbar {
        position: sticky;
        top: 0;
        z-index: 20;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 18px;
        background: #14101C;
        border-bottom: 1px solid rgba(255,255,255,0.12);
        color: #F3EFEA;
        font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
        font-size: 13px;
      }
      .standalone-toolbar button {
        border: none;
        border-radius: 10px;
        padding: 8px 16px;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
      }
      .btn-print-now {
        background: linear-gradient(90deg, #8B42C9, #C99A35);
        color: #FFFFFF;
      }
      .btn-close-tab {
        background: rgba(255,255,255,0.1);
        color: #F3EFEA;
      }
      .standalone-stage {
        display: flex;
        justify-content: center;
        padding: 24px 12px 40px;
      }
      .standalone-sheet-wrap {
        background: #FFFFFF;
        box-shadow: 0 20px 44px rgba(0, 0, 0, 0.45);
      }
      @media print {
        html, body {
          width: 80mm !important;
          min-width: 80mm !important;
          max-width: 80mm !important;
          height: auto !important;
          min-height: 0 !important;
          background: #FFFFFF !important;
          overflow: visible !important;
        }
        .standalone-toolbar,
        .no-print {
          display: none !important;
        }
        #novaluxe-pos-receipt-print-portal.standalone-stage {
          display: block !important;
          width: 80mm !important;
          max-width: 80mm !important;
          padding: 0 !important;
          margin: 0 !important;
        }
        .standalone-sheet-wrap {
          box-shadow: none !important;
          width: 80mm !important;
          max-width: 80mm !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .novaluxe-receipt-paper {
          width: 80mm !important;
          max-width: 80mm !important;
          padding: 3mm 3.5mm 4mm 3.5mm !important;
          margin: 0 !important;
          border: none !important;
          box-shadow: none !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
      }
    </style>
  </head>
  <body>
    <div class="standalone-toolbar no-print">
      <div>
        <strong>NOVALUXE 80mm Thermal Receipt</strong>
        <span style="opacity:0.72;margin-left:8px;">${safeRef}</span>
      </div>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn-print-now" onclick="window.print()">Print / Select Printer</button>
        <button type="button" class="btn-close-tab" onclick="window.close()">Close</button>
      </div>
    </div>
    <div id="novaluxe-pos-receipt-print-portal" class="standalone-stage">
      <div class="standalone-sheet-wrap">
        ${receiptPaperHtml}
      </div>
    </div>
    <script>
      (function () {
        var printed = false;
        function triggerPrint() {
          if (printed) return;
          printed = true;
          try {
            window.focus();
            window.print();
          } catch (e) {}
        }
        if (document.fonts && document.fonts.ready) {
          Promise.race([
            document.fonts.ready,
            new Promise(function (resolve) { setTimeout(resolve, 550); })
          ]).then(function () {
            setTimeout(triggerPrint, 120);
          });
        } else {
          window.addEventListener('load', function () {
            setTimeout(triggerPrint, 250);
          });
        }
      })();
    </script>
  </body>
</html>`;
}

export const PosReceiptModal: React.FC<PosReceiptModalProps> = ({
  receipt,
  settings,
  isDemoReceipt,
  canSuperviseSales,
  isVerifyingPayment,
  voidError,
  onClose,
  onVerifyPayment,
  onRequestVoid,
  onRequestRefund
}) => {
  const [feedCycle, setFeedCycle] = useState(0);
  const [isFeeding, setIsFeeding] = useState(true);
  const [printFallbackUrl, setPrintFallbackUrl] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const printCloneContainerRef = useRef<HTMLDivElement | null>(null);
  const fallbackBlobUrlRef = useRef<string | null>(null);

  // Clean up any created printable blob URL when switching receipts or closing modal
  useEffect(() => {
    setPrintNotice(null);
    setPrintFallbackUrl(null);
    return () => {
      if (fallbackBlobUrlRef.current) {
        URL.revokeObjectURL(fallbackBlobUrlRef.current);
        fallbackBlobUrlRef.current = null;
      }
    };
  }, [receipt.id, receipt.orderReference]);

  // Physics-driven thermal printer roll-out animation (works regardless of OS reduced-motion overrides)
  useEffect(() => {
    const trackEl = trackRef.current;
    const paperEl = paperRef.current;
    if (!trackEl || !paperEl) return;

    let rafId = 0;
    let startDelayId = 0;
    let cancelled = false;

    setIsFeeding(true);

    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }

    const peekHeight = 22;
    const measureFullHeight = () => {
      const measured = Math.max(paperEl.scrollHeight, paperEl.offsetHeight, 500);
      return measured + 16;
    };

    const fullHeight = measureFullHeight();

    // Start tucked cleanly inside the metallic printer exit slit with serrated edge peeking out
    trackEl.style.height = `${peekHeight}px`;
    paperEl.style.transform = `translate3d(0, ${-(fullHeight - peekHeight)}px, 0)`;

    const durationMs = 1450;

    startDelayId = window.setTimeout(() => {
      if (cancelled) return;
      const resolvedFullHeight = measureFullHeight();
      const startTime = performance.now();

      const step = (now: number) => {
        if (cancelled) return;
        const elapsed = now - startTime;
        const rawProgress = Math.min(1, elapsed / durationMs);
        const eased = thermalFeedEase(rawProgress);

        const currentHeight = Math.round(peekHeight + (resolvedFullHeight - peekHeight) * eased);
        const currentOffset = Math.round(-(resolvedFullHeight - currentHeight));

        trackEl.style.height = `${currentHeight}px`;
        paperEl.style.transform = `translate3d(0, ${currentOffset}px, 0)`;

        if (rawProgress < 1) {
          rafId = window.requestAnimationFrame(step);
        } else {
          trackEl.style.height = 'auto';
          paperEl.style.transform = 'translate3d(0, 0, 0)';
          setIsFeeding(false);
        }
      };

      rafId = window.requestAnimationFrame(step);
    }, 75);

    return () => {
      cancelled = true;
      window.clearTimeout(startDelayId);
      window.cancelAnimationFrame(rafId);
    };
  }, [receipt.id, receipt.orderReference, feedCycle]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleReplayFeed = () => {
    setFeedCycle(prev => prev + 1);
  };

  const generatePrintableSheetUrl = useCallback((): string | null => {
    const sourcePaper =
      printCloneContainerRef.current?.querySelector('.novaluxe-receipt-paper') ||
      paperRef.current?.querySelector('.novaluxe-receipt-paper');
    if (!sourcePaper) return null;

    if (fallbackBlobUrlRef.current) {
      URL.revokeObjectURL(fallbackBlobUrlRef.current);
      fallbackBlobUrlRef.current = null;
    }

    const html = buildStandalonePrintableHtml(sourcePaper.outerHTML, receipt.orderReference);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    fallbackBlobUrlRef.current = url;
    setPrintFallbackUrl(url);
    return url;
  }, [receipt.orderReference]);

  const handlePrintReceipt = () => {
    // Ensure full paper is visible before printing
    if (trackRef.current && paperRef.current) {
      trackRef.current.style.height = 'auto';
      paperRef.current.style.transform = 'translate3d(0, 0, 0)';
      setIsFeeding(false);
    }

    let isEmbeddedFrame = false;
    try {
      isEmbeddedFrame = window.self !== window.top;
    } catch {
      isEmbeddedFrame = true;
    }

    let nativePrintTriggered = false;
    const onBeforePrint = () => {
      nativePrintTriggered = true;
    };

    window.addEventListener('beforeprint', onBeforePrint);
    const startedAt = performance.now();
    let printThrew = false;

    try {
      window.print();
    } catch {
      printThrew = true;
    }

    const elapsedMs = performance.now() - startedAt;
    window.removeEventListener('beforeprint', onBeforePrint);

    // On standalone browser tabs (Vercel / production URL), native window.print() handles preview & printer selection
    if (!printThrew && (nativePrintTriggered || (!isEmbeddedFrame && elapsedMs >= 0))) {
      setPrintNotice(null);
      return;
    }

    // Embedded preview iframes often block native window.print() without allow-modals.
    // Open a clean standalone 80mm print sheet in a new browser tab that triggers native Print Preview automatically.
    const sheetUrl = generatePrintableSheetUrl();
    if (!sheetUrl) {
      setPrintNotice('Could not generate the 80mm print sheet. Please refresh and try again.');
      return;
    }

    const anchor = document.createElement('a');
    anchor.href = sheetUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    setPrintNotice(
      'Print preview opened in a new tab (embedded preview frames restrict direct print dialogs). Use the buttons below if the tab did not open.'
    );
  };

  const printableFileName = `NOVALUXE-Receipt-${(receipt.orderReference || 'POS').replace(/[^A-Za-z0-9-_]/g, '')}.html`;

  const statusLabel =
    receipt.orderStatus === 'Voided'
      ? isDemoReceipt
        ? 'Demo Sale Voided'
        : 'POS Sale Voided'
      : receipt.orderStatus === 'Refunded'
        ? isDemoReceipt
          ? 'Demo Sale Refunded'
          : 'POS Sale Refunded'
        : isDemoReceipt
          ? 'Demo Sale Completed (Simulated)'
          : 'POS Sale Recorded';

  const statusTone =
    receipt.orderStatus === 'Voided' || receipt.orderStatus === 'Refunded'
      ? 'text-red-400'
      : isDemoReceipt
        ? 'text-amber-300'
        : 'text-emerald-400';

  return (
    <>
      {/* Dedicated Top-Level 80mm Single-Page Print Portal (Zero blank trailing pages) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={printCloneContainerRef}
            id="novaluxe-pos-receipt-print-portal"
            className="hidden print:block"
          >
            <ReceiptPaper
              receipt={receipt}
              settings={settings}
              isDemoReceipt={isDemoReceipt}
              isPrintClone
            />
          </div>,
          document.body
        )}

      {/* Interactive Screen Stage with Thermal Printer Slot + Rolling-Out Paper */}
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 no-print"
        role="dialog"
        aria-modal="true"
        aria-label="POS Sales Receipt Preview"
      >
        {/* Backdrop */}
        <div
          className="fixed inset-0 bg-[#0D0A14]/82 backdrop-blur-sm"
          onClick={onClose}
        />

        {/* Thermal Printer Stage Container */}
        <div className="relative z-10 w-full max-w-[410px] max-h-[94vh] flex flex-col rounded-2xl bg-[#1A1622] border border-white/10 shadow-2xl overflow-hidden">
          {/* Compact Top Status & Controls Bar */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#14101C] border-b border-white/10 shrink-0">
            <div className={`flex items-center gap-2 min-w-0 ${statusTone}`}>
              {receipt.orderStatus === 'Voided' || receipt.orderStatus === 'Refunded' ? (
                <Ban className="w-4 h-4 shrink-0" />
              ) : isDemoReceipt ? (
                <FlaskConical className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{statusLabel}</p>
                <p className="text-[10px] text-[#A89BB8] tabular-nums">
                  80mm Thermal POS · {isFeeding ? 'Rolling out receipt…' : 'Ready to print'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleReplayFeed}
                title="Replay receipt roll-out"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#D8CEE5] hover:text-white bg-white/5 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isFeeding ? 'animate-spin' : ''}`} />
                <span>Roll Preview</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close receipt preview"
                className="p-1.5 rounded-lg text-[#A89BB8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {voidError && (
            <div className="mx-4 mt-3 p-2.5 rounded-xl bg-red-950/60 border border-red-700/60 text-red-200 text-xs flex items-start gap-2 shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{voidError}</span>
            </div>
          )}

          {/* Scrollable Thermal Printer Slot + Rolling-Out Paper Viewport */}
          <div
            ref={viewportRef}
            className="flex-1 overflow-y-auto px-4 pt-5 pb-6 bg-gradient-to-b from-[#2B2635] via-[#24202D] to-[#1C1825]"
          >
            <div className="flex flex-col items-center">
              {/* Metallic Brushed-Aluminum POS Printer Slot */}
              <div className="relative z-20 w-[340px] max-w-full rounded-[14px] p-[5px] bg-gradient-to-b from-[#F3F4F6] via-[#D4D7DD] to-[#9CA3AF] shadow-[0_10px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.9)]">
                {/* Inner beveled metallic frame */}
                <div className="rounded-[10px] px-3 pt-2 pb-2.5 bg-gradient-to-b from-[#BFC4CC] via-[#E6E8EC] to-[#C9CDD5] shadow-[inset_0_1px_2px_rgba(0,0,0,0.22)]">
                  <div className="flex items-center justify-between mb-1.5 px-1">
                    <span className="text-[8px] font-extrabold tracking-[0.18em] text-[#4B505B] uppercase">
                      NOVALUXE · 80MM THERMAL
                    </span>
                    <span className="inline-flex items-center gap-1 text-[8px] font-bold uppercase tracking-wider text-[#3B404A]">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isFeeding
                            ? 'bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.9)] pos-printer-led-active'
                            : 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]'
                        }`}
                      />
                      <span>{isFeeding ? 'FEED' : 'READY'}</span>
                    </span>
                  </div>
                  {/* Recessed dark thermal paper exit slit */}
                  <div className="relative h-[13px] rounded-full bg-gradient-to-b from-[#09080C] via-[#1B1822] to-[#2C2736] shadow-[inset_0_2px_4px_rgba(0,0,0,0.9),0_1px_0_rgba(255,255,255,0.65)]" />
                </div>
              </div>

              {/* Clipped Paper Exit Track — dynamically expands as receipt rolls out of the slot */}
              <div
                ref={trackRef}
                className="relative z-10 -mt-[14px] w-[320px] max-w-full overflow-hidden flex items-start justify-center pt-[6px] pb-4"
              >
                <div
                  ref={paperRef}
                  className="will-change-transform shadow-[0_16px_34px_rgba(0,0,0,0.42)]"
                >
                  <ReceiptPaper
                    receipt={receipt}
                    settings={settings}
                    isDemoReceipt={isDemoReceipt}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Supervisor Actions & Primary Print Footer */}
          <div className="px-4 py-3 bg-[#14101C] border-t border-white/10 space-y-2.5 shrink-0">
            {printNotice && printFallbackUrl && (
              <div className="p-2.5 rounded-xl bg-purple-950/60 border border-purple-500/40 text-[#E9DDF5] text-[11px] space-y-2">
                <p className="leading-snug">{printNotice}</p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={printFallbackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#8B42C9] hover:bg-[#9B52D9] text-white font-semibold text-[11px] transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Print Preview Tab</span>
                  </a>
                  <a
                    href={printFallbackUrl}
                    download={printableFileName}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[#F3EFEA] font-semibold text-[11px] transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download 80mm Sheet</span>
                  </a>
                </div>
              </div>
            )}

            {canSuperviseSales &&
              receipt.orderStatus !== 'Voided' &&
              receipt.orderStatus !== 'Refunded' &&
              receipt.orderStatus !== 'Cancelled' && (
                <div className="flex flex-wrap gap-2">
                  {receipt.paymentStatus !== 'Paid' && (
                    <button
                      type="button"
                      disabled={isVerifyingPayment}
                      onClick={() => onVerifyPayment(receipt)}
                      className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {isVerifyingPayment
                          ? 'Verifying...'
                          : isDemoReceipt
                            ? 'Simulate Payment Verify'
                            : 'Verify External Payment'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRequestVoid(receipt)}
                    className="py-2 px-3 rounded-xl bg-red-950/50 hover:bg-red-950/80 border border-red-800/60 text-red-200 font-semibold text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{isDemoReceipt ? 'Demo Void' : 'Void Sale'}</span>
                  </button>
                  {receipt.paymentStatus === 'Paid' && (
                    <button
                      type="button"
                      onClick={() => onRequestRefund(receipt)}
                      className="py-2 px-3 rounded-xl bg-amber-950/50 hover:bg-amber-950/80 border border-amber-700/60 text-amber-200 font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                    >
                      {isDemoReceipt ? 'Demo Refund' : 'Issue Refund'}
                    </button>
                  )}
                </div>
              )}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={handlePrintReceipt}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#8B42C9] to-[#C99A35] hover:opacity-95 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Print Receipt</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="py-2.5 px-4 rounded-xl bg-white/8 hover:bg-white/12 border border-white/15 text-[#F3EFEA] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {isDemoReceipt ? 'New Demo Sale' : 'New Sale'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
