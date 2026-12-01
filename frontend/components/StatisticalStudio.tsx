"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Database, CheckCircle, XCircle, TrendingUp, Calculator, Sparkles } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';

export default function StatisticalStudio({ isLightMode = false }: { isLightMode?: boolean }) {
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [activeStage, setActiveStage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('http://localhost:8000/api/regression/run', { method: 'POST' });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData?.detail || 'Analysis execution failed');
      }
      const data = await response.json();
      
      if (data.error) throw new Error(data.error);
      
      setResults(data);
      setActiveStage(1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const formatNum = (num: any, decimals: number = 4) => {
    if (num === undefined || num === null || isNaN(Number(num))) return "N/A";
    return Number(num).toFixed(decimals);
  };

  const getCorrelationData = () => {
    if (!results?.stage1_correlation) return [];
    return Object.entries(results.stage1_correlation)
      .filter(([_, value]) => value !== null && !isNaN(Number(value)))
      .map(([feature, value]) => ({
        feature: feature.replace(/_/g, ' '),
        correlation: Number(value)
      }));
  };

  return (
    <div className={`p-8 sm:p-10 min-h-[600px] w-full transition-colors duration-500 ${isLightMode ? 'text-slate-700' : 'text-slate-100'}`}>
      <div className={`flex justify-between items-center mb-8 border-b pb-6 ${isLightMode ? 'border-slate-200/80' : 'border-gray-800'}`}>
        <div>
          <h2 className={`text-2xl font-bold flex items-center gap-2 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
            <Calculator className="w-6 h-6 text-indigo-400"/> Statistical Engine
          </h2>
          <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Multi-stage Automated Ordinary Least Squares (OLS) regression suite.</p>
        </div>
        <Button onClick={runAnalysis} disabled={loading} className={`px-8 py-6 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold glow-btn-indigo ${isLightMode ? 'disabled:bg-slate-100 disabled:text-slate-400' : 'disabled:bg-gray-800 disabled:text-gray-500'}`}>
          {loading ? 'Computing...' : 'Execute Pipeline'}
        </Button>
      </div>

      {error && <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-300 rounded-2xl text-sm font-semibold">{error}</div>}

      {!results && !loading && !error && (
        <div className={`text-center py-24 glass-panel rounded-[24px] border shadow-xl ${isLightMode ? 'text-slate-500 border-slate-200/80 shadow-slate-100/50' : 'text-slate-400 border-gray-800/80'}`}>
          <Database className="w-12 h-12 mb-4 mx-auto opacity-30 text-indigo-500" />
          <p className={`font-semibold ${isLightMode ? 'text-slate-800' : 'text-slate-300'}`}>Statistical Pipeline Ready</p>
          <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Click Execute Pipeline to launch the OLS mathematical diagnostic models.</p>
        </div>
      )}

      {results && (
        <div className="flex flex-col md:flex-row gap-8">
          <div className="w-full md:w-1/4 flex flex-col gap-2">
            {[
              { num: 1, label: "1. Correlation Matrix" },
              { num: 2, label: "2. Strongest Predictor" },
              { num: 3, label: "3. Baseline MLR" },
              { num: 4, label: "4. T-Test Pruning" },
              { num: 5, label: "5. Optimized Model" }
            ].map((stg) => (
              <button 
                key={stg.num} 
                onClick={() => setActiveStage(stg.num)} 
                className={`text-left px-5 py-4 rounded-[16px] font-bold text-xs uppercase tracking-wider transition-all duration-200 border ${
                  activeStage === stg.num 
                    ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 border-transparent' 
                    : isLightMode 
                      ? 'text-slate-500 hover:bg-slate-50 hover:text-slate-800 border-slate-200 bg-white shadow-sm' 
                      : 'text-slate-400 hover:bg-[#141b2d]/50 hover:text-white border-gray-800/30'
                }`}
              >
                {stg.label}
              </button>
            ))}
          </div>

          <div className={`w-full md:w-3/4 glass-panel p-6 md:p-8 rounded-[24px] border shadow-xl min-h-[500px] ${
            isLightMode ? 'border-slate-200/80 shadow-slate-100/50' : 'border-gray-800'
          }`}>
            
            {activeStage === 1 && (
              <div>
                <h3 className={`text-xl font-bold mb-4 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>Feature Correlation</h3>
                <p className={`text-xs mb-6 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Measures the linear association strength of features against target variable (from -1 to +1).</p>
                <ResponsiveContainer width="100%" height={400}>
                  <BarChart data={getCorrelationData()} layout="vertical" margin={{ left: 100 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke={isLightMode ? "#e2e8f0" : "#1e293b"} />
                    <XAxis type="number" domain={[-1, 1]} tick={{ fill: isLightMode ? '#475569' : '#94a3b8' }} axisLine={false} />
                    <YAxis dataKey="feature" type="category" width={120} tick={{ fill: isLightMode ? '#475569' : '#94a3b8' }} axisLine={false} />
                    <Tooltip contentStyle={isLightMode ? { backgroundColor: '#fff', borderColor: '#e2e8f0', color: '#0f172a' } : { backgroundColor: '#0d1222', borderColor: '#1e293b', color: '#fff' }} />
                    <Bar dataKey="correlation" radius={[0, 4, 4, 0]} barSize={20}>
                      {getCorrelationData().map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.correlation > 0 ? '#6366f1' : '#ef4444'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {activeStage === 2 && results?.stage2_slr && (
              <div className="space-y-6">
                <div>
                  <h3 className={`text-xl font-bold mb-1 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>Strongest Isolated Predictor</h3>
                  <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>The single feature explaining the highest proportion of target variance.</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className={`p-5 rounded-2xl border ${isLightMode ? 'bg-slate-50/50 border-slate-100 shadow-sm' : 'bg-[#141b2d]/50 border-gray-800'}`}>
                    <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Primary Driver</p>
                    <h4 className={`text-xl font-black ${isLightMode ? 'text-slate-900' : 'text-white'}`}>{String(results.stage2_slr.primary_driver || '').replace(/_/g, ' ')}</h4>
                  </div>
                  <div className={`p-5 rounded-2xl border ${isLightMode ? 'bg-slate-50/50 border-slate-100 shadow-sm' : 'bg-[#141b2d]/50 border-gray-800'}`}>
                    <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>R-Squared Strength</p>
                    <h4 className={`text-xl font-black ${isLightMode ? 'text-indigo-600' : 'text-indigo-400'}`}>{(Number(results.stage2_slr.r_squared) * 100).toFixed(1)}%</h4>
                  </div>
                  <div className={`p-5 rounded-2xl border ${isLightMode ? 'bg-slate-50/50 border-slate-100 shadow-sm' : 'bg-[#141b2d]/50 border-gray-800'}`}>
                    <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Linear Coefficient</p>
                    <h4 className={`text-xl font-black ${isLightMode ? 'text-slate-900' : 'text-white'}`}>{formatNum(results.stage2_slr.coefficient)}</h4>
                  </div>
                  <div className={`p-5 rounded-2xl border ${isLightMode ? 'bg-slate-50/50 border-slate-100 shadow-sm' : 'bg-[#141b2d]/50 border-gray-800'}`}>
                    <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>P-Value Significance</p>
                    <h4 className={`text-xl font-black ${
                      Number(results.stage2_slr.p_value) < 0.05 
                        ? (isLightMode ? "text-emerald-600" : "text-emerald-400") 
                        : (isLightMode ? "text-rose-600" : "text-rose-400")
                    }`}>
                      {formatNum(results.stage2_slr.p_value)} {Number(results.stage2_slr.p_value) < 0.05 ? "(Significant)" : "(No Impact)"}
                    </h4>
                  </div>
                </div>
              </div>
            )}

            {activeStage === 3 && results?.stage3_baseline?.coefficients && (
              <div>
                <div className="mb-6">
                  <h3 className={`text-xl font-bold mb-1 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>Baseline Model (MLR)</h3>
                  <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Full Multiple Linear Regression containing all features before pruning.</p>
                </div>
                <div className={`overflow-x-auto rounded-2xl border ${isLightMode ? 'border-slate-200' : 'border-gray-800/80'}`}>
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className={`border-b text-xs font-bold uppercase tracking-wider ${isLightMode ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-[#141b2d]/70 border-gray-800 text-slate-400'}`}>
                        <th className="py-3 px-6">Feature</th>
                        <th className="py-3 px-6 text-right">Coefficient</th>
                        <th className="py-3 px-6 text-right">P-Value (Significance)</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${isLightMode ? 'divide-slate-200/80' : 'divide-gray-800'}`}>
                      {Object.entries(results.stage3_baseline.coefficients).map(([key, val]) => (
                        <tr key={key} className={`transition-colors duration-150 border-b ${isLightMode ? 'hover:bg-slate-50/50 border-slate-100' : 'hover:bg-[#141b2d]/30 border-gray-800'}`}>
                          <td className={`py-3 px-6 font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>{key}</td>
                          <td className={`py-3 px-6 text-right font-mono ${isLightMode ? 'text-slate-600' : 'text-slate-300'}`}>{formatNum(val)}</td>
                          <td className={`py-3 px-6 text-right font-mono font-bold ${
                            Number(results.stage3_baseline.p_values?.[key]) < 0.05 
                              ? (isLightMode ? "text-emerald-600" : "text-emerald-400") 
                              : (isLightMode ? "text-rose-600" : "text-rose-400")
                          }`}>
                            {formatNum(results.stage3_baseline.p_values?.[key])}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeStage === 4 && results?.stage4_reduction && (
              <div className="space-y-6">
                <div>
                  <h3 className={`text-xl font-bold mb-1 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>Statistical Pruning (The T-Test)</h3>
                  <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Evaluating feature significance. Discards variables where p &gt; 0.05 (failed 95% confidence threshold).</p>
                </div>
                
                <div className={`p-4 border rounded-2xl text-sm font-semibold ${isLightMode ? 'bg-indigo-50/50 border-indigo-100 text-indigo-700' : 'bg-indigo-500/10 border-indigo-500/25 text-indigo-300'}`}>
                  {results.stage4_reduction.message}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className={`flex-1 p-5 rounded-2xl border ${isLightMode ? 'bg-emerald-50/50 border-emerald-100 text-slate-700' : 'bg-emerald-500/10 border-emerald-500/25 text-slate-200'}`}>
                    <b className={`text-xs uppercase tracking-widest block mb-2 ${isLightMode ? 'text-emerald-700' : 'text-emerald-400'}`}>🟢 Retained Features (p &lt; 0.05):</b>
                    {results.stage4_reduction.kept_features && results.stage4_reduction.kept_features.length > 0 ? (
                      <div className="flex flex-wrap gap-2 mt-3">
                        {results.stage4_reduction.kept_features.map((f: string) => (
                          <span key={f} className={`px-2.5 py-1 rounded-full text-xs font-bold border ${isLightMode ? 'bg-emerald-100/50 text-emerald-700 border-emerald-200' : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/20'}`}>{f}</span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400 text-xs italic">No features retained.</span>
                    )}
                  </div>
                  <div className={`flex-1 p-5 rounded-2xl border ${isLightMode ? 'bg-rose-50/50 border-rose-100 text-slate-700' : 'bg-rose-500/10 border-rose-500/25 text-slate-200'}`}>
                    <b className={`text-xs uppercase tracking-widest block mb-2 ${isLightMode ? 'text-rose-700' : 'text-rose-400'}`}>🔴 Pruned Features (p &gt; 0.05):</b>
                    {results.stage4_reduction.dropped_features && results.stage4_reduction.dropped_features.length > 0 ? (
                      <div className="flex flex-wrap gap-2 mt-3">
                        {results.stage4_reduction.dropped_features.map((f: string) => (
                          <span key={f} className={`px-2.5 py-1 rounded-full text-xs font-bold border ${isLightMode ? 'bg-rose-100/50 text-rose-700 border-rose-200' : 'bg-rose-500/20 text-rose-400 border-rose-500/20'}`}>{f}</span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400 text-xs italic">No features discarded.</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeStage === 5 && results?.stage5_optimized && (
              <div className="space-y-6">
                <div>
                  <h3 className={`text-xl font-bold mb-1 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>Optimized Regression Engine</h3>
                  <p className={`text-xs ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>The final, pruned OLS mathematical model optimized for deployment.</p>
                </div>
                {results.stage5_optimized.error ? (
                  <div className="p-4 bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-300 rounded-2xl text-sm font-semibold">{results.stage5_optimized.error}</div>
                ) : (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                      <div className={`p-5 rounded-2xl border ${isLightMode ? 'bg-slate-50/50 border-slate-100 shadow-sm' : 'bg-[#141b2d]/50 border-gray-800'}`}>
                        <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Optimized R-Squared</p>
                        <h4 className={`text-2xl font-black ${isLightMode ? 'text-indigo-600' : 'text-indigo-400'}`}>{(Number(results.stage5_optimized.r_squared) * 100).toFixed(1)}%</h4>
                      </div>
                      <div className={`p-5 rounded-2xl border ${isLightMode ? 'bg-slate-50/50 border-slate-100 shadow-sm' : 'bg-[#141b2d]/50 border-gray-800'}`}>
                        <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Model Intercept</p>
                        <h4 className={`text-2xl font-black ${isLightMode ? 'text-slate-900' : 'text-white'}`}>{formatNum(results.stage5_optimized.baseline_intercept)}</h4>
                      </div>
                    </div>

                    <div className={`border rounded-2xl overflow-hidden shadow-inner ${isLightMode ? 'border-slate-200' : 'border-gray-800'}`}>
                      <div className={`py-3 px-6 border-b text-xs font-bold uppercase tracking-wider ${isLightMode ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-[#141b2d]/70 border-gray-800 text-white'}`}>
                        Optimized Driver Weights (Beta Coefficients)
                      </div>
                      <div className={`divide-y ${isLightMode ? 'divide-slate-200 bg-white/50' : 'divide-gray-800 bg-[#0d1222]/40'}`}>
                        {Object.entries(results.stage5_optimized.coefficients).map(([feature, val]) => (
                          <div key={feature} className={`py-3.5 px-6 flex justify-between items-center text-sm ${isLightMode ? 'border-b border-slate-100' : ''}`}>
                            <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>{feature}</span>
                            <span className={`font-mono font-bold ${isLightMode ? 'text-indigo-600' : 'text-indigo-400'}`}>{formatNum(val)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* OLS AI Narrative Interpreter */}
            {results.ai_interpretation && (
              <div className={`mt-8 p-6 rounded-2xl border relative overflow-hidden transition-colors duration-300 ${
                isLightMode ? "bg-[#f5f7ff] border-indigo-100/80 shadow-sm" : "bg-[#111728]/40 border-gray-800"
              }`}>
                <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500"></div>
                <div className="flex items-start gap-4">
                  <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-500 flex-shrink-0">
                    <Sparkles className="w-5 h-5 animate-pulse" />
                  </div>
                  <div className="space-y-2 flex-1">
                    <h4 className={`text-sm font-extrabold transition-colors duration-300 ${isLightMode ? "text-slate-800" : "text-white"}`}>
                      AI Narrative Summary
                    </h4>
                    <p className={`text-xs leading-relaxed whitespace-pre-line transition-colors duration-300 ${isLightMode ? "text-slate-600" : "text-slate-300"}`}>
                      {results.ai_interpretation}
                    </p>
                  </div>
                </div>
              </div>
            )}

          </div>
        </div>
      )}
    </div>
  );
}