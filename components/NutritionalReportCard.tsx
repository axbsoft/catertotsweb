
import React, { useMemo } from 'react';
import { Student, OrderDetail, MenuItem } from '../types';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';

interface NutritionalReportCardProps {
  student: Student;
  orders: OrderDetail[];
  menuItems: MenuItem[];
  onBack: () => void;
}

const NutritionalReportCard: React.FC<NutritionalReportCardProps> = ({ student, orders, menuItems, onBack }) => {
  
  const stats = useMemo(() => {
      // Filter last 30 days of confirmed orders
      const recentOrders = orders.filter(o => 
          o.studentId === student.id && 
          o.status === 'confirmed'
      );

      let totalProtein = 0;
      let totalCarbs = 0;
      let totalFat = 0;
      let totalCalories = 0;
      let veggieCount = 0;
      let fruitCount = 0;

      const parseNutrient = (val?: string) => val ? parseFloat(val.replace(/[^0-9.]/g, '')) : 0;

      recentOrders.forEach(order => {
          const items = [order.entreeId, ...order.sideIds, order.drinkId].filter(Boolean);
          items.forEach(id => {
              const item = menuItems.find(i => i.id === id);
              if (item && item.nutrition) {
                  totalProtein += parseNutrient(item.nutrition.protein);
                  totalCarbs += parseNutrient(item.nutrition.carbs);
                  totalFat += parseNutrient(item.nutrition.fat);
                  totalCalories += item.nutrition.calories;

                  if (item.tags.includes('Veggie')) veggieCount++;
                  if (item.tags.includes('Fruit')) fruitCount++;
              }
          });
      });

      // Avoid division by zero
      const count = recentOrders.length || 1; 

      return {
          totalMeals: recentOrders.length,
          avgProtein: Math.round(totalProtein / count),
          avgCarbs: Math.round(totalCarbs / count),
          avgFat: Math.round(totalFat / count),
          avgCalories: Math.round(totalCalories / count),
          veggieCount,
          fruitCount
      };
  }, [orders, student, menuItems]);

  const chartData = [
      { name: 'Protein', user: stats.avgProtein, rec: 20, unit: 'g' },
      { name: 'Carbs', user: stats.avgCarbs, rec: 60, unit: 'g' },
      { name: 'Fat', user: stats.avgFat, rec: 15, unit: 'g' },
  ];

  const badges = [
      { id: 'veggie', name: 'Veggie Viper', icon: '🥦', unlocked: stats.veggieCount >= 5, desc: 'Ate 5+ veggie sides' },
      { id: 'protein', name: 'Protein Paladin', icon: '💪', unlocked: stats.avgProtein >= 15, desc: 'Avg 15g+ protein' },
      { id: 'fruit', name: 'Fruit Flyer', icon: '🍎', unlocked: stats.fruitCount >= 5, desc: 'Ate 5+ fruit sides' },
      { id: 'loyal', name: 'Loyal Luncher', icon: '👑', unlocked: stats.totalMeals >= 10, desc: 'Ordered 10+ meals' }
  ];

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in slide-in-from-bottom-4 pt-6 pb-20">
        <div className="mb-8 flex items-center justify-between">
            <button onClick={onBack} className="flex items-center gap-2 bg-white px-4 py-2 rounded-full shadow-sm text-stone-500 hover:text-orange-500 font-bold text-xs uppercase tracking-widest transition-all">
                ← Back
            </button>
            <div className="text-right">
                <p className="text-xs font-bold text-stone-400 uppercase tracking-widest">Report Card</p>
                <h2 className="text-2xl font-black text-stone-800 font-display">{student?.name || 'Unknown'}</h2>
            </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            {/* Hero Card */}
            <div className="md:col-span-3 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-[2.5rem] p-8 text-white shadow-xl shadow-indigo-500/20 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full translate-x-12 -translate-y-12"></div>
                <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
                    <div>
                        <p className="font-bold text-indigo-200 uppercase tracking-widest text-xs mb-2">Monthly Power Level</p>
                        <h1 className="text-6xl font-black font-display mb-2">{stats.totalMeals} <span className="text-2xl font-bold text-indigo-200">Meals</span></h1>
                        <p className="text-sm font-medium text-indigo-100 max-w-md">
                            You've consumed enough energy to power a small lightbulb for a month! Keep fueling that brain. 🧠
                        </p>
                    </div>
                    <div className="bg-white/20 backdrop-blur-md rounded-2xl p-6 min-w-[200px] text-center border border-white/20">
                        <div className="text-4xl mb-2">⚡</div>
                        <div className="text-3xl font-black">{stats.avgCalories}</div>
                        <div className="text-[10px] font-bold uppercase tracking-widest opacity-80">Avg Calories</div>
                    </div>
                </div>
            </div>

            {/* Macro Chart */}
            <div className="md:col-span-2 bg-white rounded-[2.5rem] p-8 border border-stone-100 shadow-sm">
                <h3 className="text-lg font-black text-stone-800 font-display mb-6">Nutrient Breakdown (Avg per Lunch)</h3>
                <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} barGap={8}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f5f5f4" />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 12, fontWeight: 'bold', fill: '#a8a29e'}} dy={10} />
                            <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#a8a29e'}} />
                            <Tooltip 
                                cursor={{fill: '#f5f5f4', radius: 8}}
                                contentStyle={{borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'}}
                            />
                            <Bar dataKey="user" name="Your Lunch" fill="#f97316" radius={[4, 4, 0, 0]} barSize={20} />
                            <Bar dataKey="rec" name="Recommended" fill="#e7e5e4" radius={[4, 4, 0, 0]} barSize={20} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
                <div className="flex justify-center gap-6 mt-4">
                    <div className="flex items-center gap-2 text-xs font-bold text-stone-500">
                        <span className="w-3 h-3 rounded-full bg-orange-500"></span> You
                    </div>
                    <div className="flex items-center gap-2 text-xs font-bold text-stone-500">
                        <span className="w-3 h-3 rounded-full bg-stone-200"></span> Recommended
                    </div>
                </div>
            </div>

            {/* Badges */}
            <div className="bg-white rounded-[2.5rem] p-8 border border-stone-100 shadow-sm">
                <h3 className="text-lg font-black text-stone-800 font-display mb-6">Badges Unlocked</h3>
                <div className="grid grid-cols-2 gap-4">
                    {badges.map(badge => (
                        <div key={badge.id} className={`flex flex-col items-center text-center p-3 rounded-2xl border transition-all ${badge.unlocked ? 'bg-amber-50 border-amber-100 opacity-100' : 'bg-stone-50 border-stone-100 opacity-50 grayscale'}`}>
                            <div className="text-3xl mb-2">{badge.icon}</div>
                            <p className="font-bold text-stone-800 text-xs leading-tight mb-1">{badge.name}</p>
                            <p className="text-[9px] text-stone-400 font-medium leading-tight">{badge.desc}</p>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    </div>
  );
};

export default NutritionalReportCard;
