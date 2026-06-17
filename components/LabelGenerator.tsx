
import React, { useState, useMemo } from 'react';
import { OrderDetail, MenuItem } from '../types';
import { SCHOOLS, MOCK_STUDENTS } from '../constants';

interface LabelGeneratorProps {
  orders: OrderDetail[];
  menuItems: MenuItem[];
}

const LabelGenerator: React.FC<LabelGeneratorProps> = ({ orders, menuItems }) => {
  // Default to Tomorrow since prep is done day-before
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const t = new Date();
    t.setDate(t.getDate() + 1);
    return t.toISOString().split('T')[0];
  });
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('all');

  // Logic to process data for labels
  const labelData = useMemo(() => {
    // 1. Filter Orders
    let filteredOrders = orders.filter(o => o.date === selectedDate && o.status === 'confirmed');
    
    if (selectedSchoolId !== 'all') {
      filteredOrders = filteredOrders.filter(o => o.schoolId === selectedSchoolId);
    }

    // 2. Map to Label View Model
    const mapped = filteredOrders.map(order => {
      const student = MOCK_STUDENTS.find(s => s.id === order.studentId);
      const school = SCHOOLS.find(s => s.id === order.schoolId);
      const entree = menuItems.find(m => m.id === order.entreeId);

      return {
        id: order.id,
        schoolCode: school?.code || 'UNK',
        schoolName: school?.name || 'Unknown',
        grade: student?.grade || '?',
        studentName: student?.name || 'Unknown',
        mealName: entree?.name || 'Meal',
        allergies: student?.allergies || [],
        portion: order.portionSize,
        dateFormatted: new Date(order.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      };
    });

    // 3. Sort: School -> Grade -> Name
    return mapped.sort((a, b) => {
      if (a.schoolCode !== b.schoolCode) return a.schoolCode.localeCompare(b.schoolCode);
      if (a.grade !== b.grade) return a.grade.localeCompare(b.grade);
      return a.studentName.localeCompare(b.studentName);
    });
  }, [orders, selectedDate, selectedSchoolId, menuItems]);

  const schoolCounts = useMemo(() => {
      const counts: Record<string, number> = {};
      const relevantOrders = orders.filter(o => o.date === selectedDate && o.status === 'confirmed');
      relevantOrders.forEach(o => {
          counts[o.schoolId] = (counts[o.schoolId] || 0) + 1;
      });
      return counts;
  }, [orders, selectedDate]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* SCREEN UI (Hidden on Print) */}
      <div className="no-print space-y-6">
        <div className="flex flex-col md:flex-row justify-end items-start md:items-center gap-4">
          <div className="flex gap-4">
            <button 
              onClick={() => {
                 const today = new Date().toISOString().split('T')[0];
                 setSelectedDate(today);
              }}
              className={`px-4 py-2 rounded-xl text-xs uppercase tracking-widest font-bold transition-colors ${selectedDate === new Date().toISOString().split('T')[0] ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-500'}`}
            >
              Today
            </button>
            <button 
              onClick={() => {
                 const tomorrow = new Date();
                 tomorrow.setDate(tomorrow.getDate() + 1);
                 setSelectedDate(tomorrow.toISOString().split('T')[0]);
              }}
              className={`px-4 py-2 rounded-xl text-xs uppercase tracking-widest font-bold transition-colors ${selectedDate !== new Date().toISOString().split('T')[0] ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-500'}`}
            >
              Tomorrow
            </button>
            <button 
              onClick={handlePrint}
              disabled={labelData.length === 0}
              className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black px-8 py-3 rounded-xl shadow-lg shadow-orange-500/30 uppercase tracking-widest text-xs flex items-center gap-2"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2-2v4h10z" /></svg>
              Print {labelData.length} Labels
            </button>
          </div>
        </div>

        <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm flex flex-col md:flex-row gap-6 items-end">
          <div className="w-full md:w-64">
            <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2 block">Production Date</label>
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800"
            />
          </div>
          <div className="w-full md:w-64">
            <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2 block">Filter School</label>
            <select 
              value={selectedSchoolId}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
              className="w-full bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800"
            >
              <option value="all">All Schools ({Object.values(schoolCounts).reduce((a: number, b: number) => a + b, 0)})</option>
              {SCHOOLS.map(s => (
                  <option key={s.id} value={s.id}>{s.name} ({schoolCounts[s.id] || 0})</option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Preview Grid (Scaled Up for Visibility) */}
        <div className="bg-stone-50 p-8 rounded-[2rem] border-2 border-dashed border-stone-200">
           <p className="text-center text-stone-400 font-bold uppercase tracking-widest text-xs mb-6">Preview (Actual Print size will be 1.5" x 1")</p>
           
           <div className="flex flex-wrap justify-center gap-4">
              {labelData.length === 0 ? (
                <div className="text-stone-400 italic">No confirmed orders for {selectedDate}.</div>
              ) : (
                labelData.map((label, idx) => (
                  <div key={idx} className="w-[150px] h-[100px] bg-white text-black p-1 rounded-sm shadow-sm flex flex-col justify-between overflow-hidden relative border border-stone-200 select-none">
                      {/* Top Row */}
                      <div className="flex justify-between items-center border-b border-black/10 pb-0.5 px-1">
                         <span className="text-[9px] font-black leading-none">{label.schoolCode}</span>
                         <span className="text-[8px] font-bold leading-none">{label.dateFormatted}</span>
                      </div>
                      
                      {/* Middle */}
                      <div className="flex flex-col items-center justify-center flex-1 leading-none py-0.5">
                         <span className="text-[12px] font-extrabold text-center leading-tight line-clamp-2 w-full px-1">{label.studentName}</span>
                         <span className="text-[9px] font-bold mt-0.5 text-stone-600">{label.grade}</span>
                      </div>

                      {/* Meal */}
                      <div className="text-[8px] text-center whitespace-nowrap overflow-hidden text-ellipsis px-1 font-medium pb-0.5">
                        {label.mealName}
                      </div>

                      {/* Footer: Allergy or Junior Tag */}
                      {(label.portion === 'Junior' || label.allergies.length > 0) && (
                        <div className="flex justify-center gap-1 mb-0.5">
                            {label.portion === 'Junior' && (
                            <span className="bg-black text-white text-[8px] font-bold px-1 rounded-[1px] leading-none flex items-center">JR</span>
                            )}
                            {label.allergies.length > 0 && (
                            <span className="bg-black text-white text-[8px] font-bold px-1 rounded-[1px] leading-none flex items-center uppercase">
                                ⚠️ {label.allergies[0]}
                            </span>
                            )}
                        </div>
                      )}
                  </div>
                ))
              )}
           </div>
        </div>
      </div>

      {/* PRINT AREA (Visible only on Print) */}
      <div id="label-print-area">
        {labelData.map((label, idx) => (
          <div key={idx} className="label-page-break">
              {/* Top Row: School | Date */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #000', paddingBottom: '1px', marginBottom: '1px' }}>
                  <span style={{ fontSize: '10px', fontWeight: '900', fontFamily: 'sans-serif' }}>{label.schoolCode}</span>
                  <span style={{ fontSize: '8px', fontWeight: '700', fontFamily: 'sans-serif' }}>{label.dateFormatted}</span>
              </div>
              
              {/* Main Content */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ fontSize: '13px', fontWeight: '900', textAlign: 'center', lineHeight: '1', fontFamily: 'sans-serif', width: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {label.studentName}
                  </span>
                  <span style={{ fontSize: '10px', fontWeight: 'bold', marginTop: '1px', fontFamily: 'sans-serif' }}>{label.grade}</span>
              </div>

              {/* Meal Name */}
              <div style={{ fontSize: '8px', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'sans-serif', marginBottom: '1px' }}>
                {label.mealName}
              </div>

              {/* Footer Alerts */}
              {(label.portion === 'Junior' || label.allergies.length > 0) && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: '2px', marginTop: '1px' }}>
                    {label.portion === 'Junior' && (
                      <span style={{ backgroundColor: '#000', color: '#fff', fontSize: '9px', fontWeight: 'bold', padding: '1px 3px', borderRadius: '2px' }}>JR</span>
                    )}
                    {label.allergies.length > 0 && (
                      <span style={{ backgroundColor: '#000', color: '#fff', fontSize: '9px', fontWeight: 'bold', padding: '1px 3px', borderRadius: '2px' }}>
                        ⚠️ {label.allergies[0].toUpperCase().substring(0, 8)}
                      </span>
                    )}
                </div>
              )}
          </div>
        ))}
      </div>

      <style>{`
        @media print {
          @page {
            size: 1.5in 1in;
            margin: 0;
          }
          body * {
            visibility: hidden;
          }
          #label-print-area, #label-print-area * {
            visibility: visible;
          }
          #label-print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            margin: 0;
            padding: 0;
          }
          .no-print {
            display: none !important;
          }
          .label-page-break {
            page-break-after: always;
            break-after: page;
            width: 1.5in;
            height: 1in;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            padding: 2px;
            box-sizing: border-box;
          }
        }
      `}</style>
    </div>
  );
};

export default LabelGenerator;
