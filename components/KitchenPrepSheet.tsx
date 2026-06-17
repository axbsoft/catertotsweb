
import React, { useState, useMemo } from 'react';
import { OrderDetail, BulkOrder, MenuItem, School } from '../types';
import { SCHOOLS } from '../constants';

interface KitchenPrepSheetProps {
  orders: OrderDetail[];
  bulkOrders: BulkOrder[];
  menuItems: MenuItem[];
  schools: School[];
}

const CARD_COLORS = [
    { bg: 'bg-orange-50', border: 'border-orange-100', text: 'text-orange-900', headerBorder: 'border-orange-200' },
    { bg: 'bg-sky-50', border: 'border-sky-100', text: 'text-sky-900', headerBorder: 'border-sky-200' },
    { bg: 'bg-emerald-50', border: 'border-emerald-100', text: 'text-emerald-900', headerBorder: 'border-emerald-200' },
    { bg: 'bg-purple-50', border: 'border-purple-100', text: 'text-purple-900', headerBorder: 'border-purple-200' },
    { bg: 'bg-rose-50', border: 'border-rose-100', text: 'text-rose-900', headerBorder: 'border-rose-200' },
    { bg: 'bg-amber-50', border: 'border-amber-100', text: 'text-amber-900', headerBorder: 'border-amber-200' },
];

const KitchenPrepSheet: React.FC<KitchenPrepSheetProps> = ({ orders, bulkOrders, menuItems, schools }) => {
  // Default to Tomorrow since prep is usually done day-before
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const t = new Date();
    t.setDate(t.getDate() + 1);
    return t.toISOString().split('T')[0];
  });

  const reportData = useMemo(() => {
      // 1. Filter Orders for Date
      const individualOrders = orders.filter(o => o.date === selectedDate && o.status === 'confirmed');
      const groupOrders = bulkOrders.filter(o => o.date === selectedDate && (o.status === 'confirmed' || o.status === 'pending'));

      // 2. Aggregate Totals
      const itemTotals: Record<string, { name: string, total: number, boxed: number, family: number, category: string }> = {};
      const schoolBreakdown: Record<string, { name: string, items: Record<string, { total: number, boxed: number, family: number }> }> = {};

      const addItem = (itemId: string, qty: number, isFamily: boolean, schoolId: string) => {
          const item = menuItems.find(i => i.id === itemId);
          if (!item) return;

          // --- Aggregated Totals ---
          if (!itemTotals[itemId]) {
              itemTotals[itemId] = { name: item.name, total: 0, boxed: 0, family: 0, category: item.category };
          }
          itemTotals[itemId].total += qty;
          if (isFamily) itemTotals[itemId].family += qty;
          else itemTotals[itemId].boxed += qty;

          // --- School Breakdown ---
          if (!schoolBreakdown[schoolId]) {
              const schoolName = schools.find(s => s.id === schoolId)?.name || SCHOOLS.find(s => s.id === schoolId)?.name || 'Unknown School';
              schoolBreakdown[schoolId] = { name: schoolName, items: {} };
          }
          if (!schoolBreakdown[schoolId].items[itemId]) {
              schoolBreakdown[schoolId].items[itemId] = { total: 0, boxed: 0, family: 0 };
          }
          schoolBreakdown[schoolId].items[itemId].total += qty;
          if (isFamily) schoolBreakdown[schoolId].items[itemId].family += qty;
          else schoolBreakdown[schoolId].items[itemId].boxed += qty;
      };

      // Process Individual Orders (Always Boxed)
      individualOrders.forEach(o => {
          if (o.entreeId) addItem(o.entreeId, 1, false, o.schoolId);
          if (o.sideIds) o.sideIds.forEach(sid => addItem(sid, 1, false, o.schoolId));
          if (o.drinkId) addItem(o.drinkId, 1, false, o.schoolId);
      });

      // Process Bulk Orders (Service Style Dependent)
      groupOrders.forEach(o => {
          const isFamily = o.serviceStyle === 'family';
          o.items.forEach(i => {
              addItem(i.itemId, i.quantity, isFamily, o.schoolId);
          });
      });

      // Separate Items by Category
      const allItems = Object.values(itemTotals);
      const entreeItems = allItems.filter(i => i.category === 'entree').sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      const sideItems = allItems.filter(i => i.category !== 'entree').sort((a, b) => {
          if (a.category !== b.category) return (a.category || '').localeCompare(b.category || '');
          return (a.name || '').localeCompare(b.name || '');
      });

      return { entreeItems, sideItems, schoolBreakdown, totalMeals: entreeItems.reduce((a, b) => a + b.total, 0) };
  }, [orders, bulkOrders, selectedDate, menuItems, schools]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-[3rem] p-8 border border-stone-100 shadow-xl overflow-hidden">
        {/* Header Controls (Screen Only) */}
        <div className="flex justify-between items-center mb-8 no-print">
            <div>
                <h2 className="text-2xl font-black text-stone-800 font-display">Prep Sheet</h2>
                <p className="text-stone-500 font-medium text-sm">Production totals and packing list.</p>
            </div>
            <div className="flex items-center gap-4">
                <input 
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800"
                />
                <button 
                    onClick={handlePrint}
                    className="bg-stone-900 text-white px-6 py-3 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-black transition-colors flex items-center gap-2 shadow-lg"
                >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 00-2-2v4h10z" /></svg>
                    Print Report
                </button>
            </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto custom-scrollbar" id="prep-print-area">
            {/* PRINT HEADER */}
            <div className="mb-8 border-b-2 border-black pb-4 hidden print-block">
                <div className="flex justify-between items-end">
                    <div>
                        <h1 className="text-3xl font-black uppercase tracking-tighter">Kitchen Prep Sheet</h1>
                        <p className="font-bold text-lg">{new Date(selectedDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                    </div>
                    <div className="text-right">
                        <p className="text-sm font-bold uppercase tracking-widest">Total Meals</p>
                        <p className="text-4xl font-black">{reportData.totalMeals}</p>
                    </div>
                </div>
            </div>

            {/* SCREEN HEADER Summary */}
            <div className="grid grid-cols-3 gap-6 mb-8 no-print">
                <div className="bg-stone-50 p-6 rounded-2xl border border-stone-100">
                    <p className="text-xs font-bold text-stone-400 uppercase tracking-widest">Total Meals</p>
                    <p className="text-4xl font-black text-stone-800">{reportData.totalMeals}</p>
                </div>
                <div className="bg-orange-50 p-6 rounded-2xl border border-orange-100">
                    <p className="text-xs font-bold text-orange-400 uppercase tracking-widest">Boxed Servings</p>
                    <p className="text-4xl font-black text-orange-600">{reportData.entreeItems.reduce((a, b) => a + b.boxed, 0)}</p>
                </div>
                <div className="bg-sky-50 p-6 rounded-2xl border border-sky-100">
                    <p className="text-xs font-bold text-sky-400 uppercase tracking-widest">Family Style Servings</p>
                    <p className="text-4xl font-black text-sky-600">{reportData.entreeItems.reduce((a, b) => a + b.family, 0)}</p>
                </div>
            </div>

            {/* 1. HOT ENTREE PRODUCTION */}
            <div className="mb-8">
                <h3 className="text-lg font-black uppercase tracking-widest border-b border-black mb-4 pb-1">Hot Entree Production</h3>
                <table className="w-full text-left text-sm">
                    <thead>
                        <tr className="border-b border-stone-300">
                            <th className="py-2 w-1/2">Item</th>
                            <th className="py-2 text-center w-1/6">Total</th>
                            <th className="py-2 text-center w-1/6">Boxed</th>
                            <th className="py-2 text-center w-1/6">Family Style</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                        {reportData.entreeItems.map((item, idx) => (
                            <tr key={idx} className="group">
                                <td className="py-3 pr-4">
                                    <span className="font-bold text-lg">{item?.name || 'Unknown'}</span>
                                </td>
                                <td className="py-3 text-center font-black text-lg">{item.total}</td>
                                <td className="py-3 text-center font-bold text-stone-500">{item.boxed || '-'}</td>
                                <td className="py-3 text-center font-bold text-stone-500">{item.family || '-'}</td>
                            </tr>
                        ))}
                        {reportData.entreeItems.length === 0 && (
                            <tr><td colSpan={4} className="py-4 text-center text-stone-400 italic">No entrees scheduled.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* 2. SIDES & DRINKS */}
            <div className="mb-12">
                <h3 className="text-lg font-black uppercase tracking-widest border-b border-black mb-4 pb-1">Sides & Drinks</h3>
                <table className="w-full text-left text-sm">
                    <thead>
                        <tr className="border-b border-stone-300">
                            <th className="py-2 w-1/2">Item</th>
                            <th className="py-2 text-center w-1/6">Total</th>
                            <th className="py-2 text-center w-1/6">Boxed</th>
                            <th className="py-2 text-center w-1/6">Family Style</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                        {reportData.sideItems.map((item, idx) => (
                            <tr key={idx} className="group">
                                <td className="py-3 pr-4">
                                    <span className="font-bold">{item?.name || 'Unknown'}</span>
                                    <span className="ml-2 text-[10px] uppercase font-bold text-stone-400 px-1 border border-stone-200 rounded">{item?.category || ''}</span>
                                </td>
                                <td className="py-3 text-center font-black text-lg">{item.total}</td>
                                <td className="py-3 text-center font-bold text-stone-500">{item.boxed || '-'}</td>
                                <td className="py-3 text-center font-bold text-stone-500">{item.family || '-'}</td>
                            </tr>
                        ))}
                        {reportData.sideItems.length === 0 && (
                            <tr><td colSpan={4} className="py-4 text-center text-stone-400 italic">No sides or drinks.</td></tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* 3. SCHOOL DISTRIBUTION */}
            <div>
                <h3 className="text-lg font-black uppercase tracking-widest border-b border-black mb-6 pb-1">School Distribution</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 print:grid-cols-2">
                    {Object.values(reportData.schoolBreakdown).map((school: any, idx) => {
                        const colors = CARD_COLORS[idx % CARD_COLORS.length];
                        return (
                            <div key={idx} className={`break-inside-avoid mb-6 border rounded-2xl p-6 shadow-sm ${colors.bg} ${colors.border} print:border-black print:bg-transparent print:shadow-none print:rounded-none`}>
                                <div className={`flex justify-between items-center mb-4 border-b pb-2 ${colors.headerBorder} print:border-black`}>
                                    <h4 className={`text-xl font-black ${colors.text} print:text-black`}>{school?.name || 'Unknown School'}</h4>
                                    <span className={`text-xs font-bold px-2 py-1 rounded-lg bg-white/50 ${colors.text} print:hidden`}>
                                        #{idx + 1}
                                    </span>
                                </div>
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className={`text-[10px] uppercase ${colors.text} opacity-60 print:text-black`}>
                                            <th className="text-left pb-2">Item</th>
                                            <th className="text-right pb-2">Qty</th>
                                            <th className="text-right pb-2">Style</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-black/5 print:divide-black/20">
                                        {Object.entries(school.items).map(([itemId, counts]: [string, any]) => {
                                            const item = menuItems.find(i => i.id === itemId);
                                            return (
                                                <tr key={itemId}>
                                                    <td className={`py-2 font-bold ${colors.text} print:text-black`}>{item?.name}</td>
                                                    <td className={`py-2 text-right font-black ${colors.text} print:text-black`}>{counts.total}</td>
                                                    <td className={`py-2 text-right text-xs font-medium ${colors.text} print:text-black`}>
                                                        {counts.boxed > 0 && <span>Boxed ({counts.boxed})</span>}
                                                        {counts.boxed > 0 && counts.family > 0 && <span className="mx-1">,</span>}
                                                        {counts.family > 0 && <span>Family ({counts.family})</span>}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>

        <style>{`
            @media print {
                @page {
                    size: auto; 
                    margin: 10mm;
                }
                body * {
                    visibility: hidden;
                }
                #prep-print-area, #prep-print-area * {
                    visibility: visible;
                }
                #prep-print-area {
                    position: absolute;
                    left: 0;
                    top: 0;
                    width: 100%;
                    overflow: visible;
                    background: white;
                }
                .no-print {
                    display: none !important;
                }
                .print-block {
                    display: block !important;
                }
            }
        `}</style>
    </div>
  );
};

export default KitchenPrepSheet;
