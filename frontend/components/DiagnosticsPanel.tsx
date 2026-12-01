"use client";

import React, { useState } from "react";
import { 
  CheckCircle2, 
  AlertTriangle, 
  Database, 
  Sparkles, 
  Columns, 
  ArrowRight, 
  AlertOctagon, 
  Check, 
  Compass, 
  ShieldAlert
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import TiltCard from "./TiltCard";

type ColumnProfile = {
  name: string;
  type: "num" | "cat" | "date";
  completeness: number;
  null_count: number;
  stats: {
    median?: number;
    min?: string | number;
    max?: string | number;
    outliers?: number;
    cardinality?: number;
    mode?: string;
    mode_pct?: number;
    range_days?: number;
  };
  is_id?: boolean;
};

type Anomaly = {
  type: "outlier" | "id";
  column: string;
  severity: "high" | "medium" | "low";
  message: string;
};

type DiagnosticsData = {
  health_score: number;
  missing_percentage: number;
  total_outliers: number;
  columns_profile: ColumnProfile[];
  anomalies: Anomaly[];
  recommendations: {
    targets: string[];
    dimensions: string[];
    temporal: string[];
  };
};

type DiagnosticsPanelProps = {
  data: DiagnosticsData;
  onQuickAction: (prompt: string) => void;
  isLightMode?: boolean;
};

export default function DiagnosticsPanel({ data, onQuickAction, isLightMode = false }: DiagnosticsPanelProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const { health_score, missing_percentage, total_outliers, columns_profile, anomalies, recommendations } = data;

  const filteredColumns = columns_profile.filter(col => 
    col.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Animated Radial score color helper
  const getScoreColor = (score: number) => {
    if (score >= 90) return "stroke-emerald-500 text-emerald-400";
    if (score >= 70) return "stroke-amber-500 text-amber-400";
    return "stroke-rose-500 text-rose-400";
  };

  const getScoreBg = (score: number) => {
    if (score >= 90) return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
    if (score >= 70) return "bg-amber-500/10 text-amber-400 border-amber-500/20";
    return "bg-rose-500/10 text-rose-400 border-rose-500/20";
  };

  // Radial progress calculations
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (health_score / 100) * circumference;

  return (
    <div className={`space-y-8 py-8 px-4 sm:px-6 md:px-8 transition-colors duration-500 ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}>
      
      {/* Title Header */}
      <div className={`flex flex-col md:flex-row md:items-center justify-between border-b pb-6 gap-4 ${isLightMode ? 'border-slate-200/80' : 'border-gray-800/80'}`}>
        <div>
          <h2 className={`text-3xl font-extrabold tracking-tight flex items-center gap-3 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
            <Compass className="w-8 h-8 text-indigo-500 animate-pulse glow-text-purple" /> Data Quality & Diagnostics
          </h2>
          <p className={`text-md mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Automated structural profiler and statistical risk assessment scanner.</p>
        </div>
        <div className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold shadow-inner transition-colors duration-300 ${
          isLightMode 
            ? 'bg-indigo-50 border-indigo-100 text-indigo-700 shadow-slate-100' 
            : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300 shadow-inner'
        }`}>
          <Database className="w-4 h-4 text-indigo-400" /> Intelligence Engine Online
        </div>
      </div>

      {/* Top Section: Health score and Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Radial Progress Score */}
        <TiltCard className="h-full">
          <Card className="glass-panel border-transparent h-full rounded-[32px] overflow-hidden flex flex-col justify-between p-8 shadow-xl">
            <CardContent className="p-0 flex flex-col items-center justify-center text-center space-y-4">
              <h3 className={`text-lg font-bold self-start transition-colors duration-300 ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>Dataset Health Score</h3>
              
              <div className="relative flex items-center justify-center my-6">
                <svg className="w-36 h-36 transform -rotate-90">
                  <circle 
                    cx="72" cy="72" r={radius} 
                    className={isLightMode ? "stroke-slate-200 fill-none" : "stroke-gray-800/50 fill-none"} 
                    strokeWidth="10" 
                  />
                  <circle 
                    cx="72" cy="72" r={radius} 
                    className={`fill-none transition-all duration-1000 ease-out ${getScoreColor(health_score)}`} 
                    strokeWidth="10" 
                    strokeDasharray={circumference} 
                    strokeDashoffset={strokeDashoffset} 
                    strokeLinecap="round"
                  />
                </svg>
                <div className="absolute flex flex-col items-center justify-center">
                  <span className={`text-4xl font-extrabold tracking-tight transition-colors duration-300 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>{health_score}</span>
                  <span className={`text-xs font-semibold uppercase tracking-widest ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>/ 100</span>
                </div>
              </div>

              <div className={`px-4 py-1.5 rounded-full border text-xs font-bold uppercase tracking-wider ${getScoreBg(health_score)}`}>
                {health_score >= 90 ? "Excellent Quality" : health_score >= 70 ? "Good Quality" : "Needs Review"}
              </div>
            </CardContent>
          </Card>
        </TiltCard>

        {/* Executive Verification Checklist */}
        <Card className={`rounded-[32px] lg:col-span-2 p-8 border shadow-xl transition-all duration-300 ${isLightMode ? 'bg-white border-slate-200/80 shadow-slate-100/50' : 'glass-panel border-gray-800'}`}>
          <CardContent className="p-0 space-y-6">
            <h3 className={`text-lg font-bold mb-2 flex items-center gap-2 ${isLightMode ? 'text-slate-800' : 'text-white'}`}>
              <CheckCircle2 className="w-5 h-5 text-indigo-400" /> Verification Checklist
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Checklist Item 1 */}
              <div className={`p-4 border rounded-2xl transition-all duration-200 ${isLightMode ? 'bg-slate-50/50 border-slate-100 hover:bg-slate-100/50' : 'bg-[#141b2d]/50 border-gray-800/50 hover:bg-[#141b2d]/80'}`}>
                <div className="w-6 h-6 rounded-full bg-emerald-500/10 flex items-center justify-center flex-shrink-0 mt-0.5 border border-emerald-500/20">
                  <Check className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>Duplicate Check</h4>
                  <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>All duplicate records detected and automatically pruned from memory.</p>
                </div>
              </div>

              {/* Checklist Item 2 */}
              <div className={`p-4 border rounded-2xl transition-all duration-200 ${isLightMode ? 'bg-slate-50/50 border-slate-100 hover:bg-slate-100/50' : 'bg-[#141b2d]/50 border-gray-800/50 hover:bg-[#141b2d]/80'}`}>
                <div className="w-6 h-6 rounded-full bg-emerald-500/10 flex items-center justify-center flex-shrink-0 mt-0.5 border border-emerald-500/20">
                  <Check className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>Normalizing Headers</h4>
                  <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Headers converted to clean, machine-ready snake_case formatting.</p>
                </div>
              </div>

              {/* Checklist Item 3 */}
              <div className={`p-4 border rounded-2xl transition-all duration-200 ${isLightMode ? 'bg-slate-50/50 border-slate-100 hover:bg-slate-100/50' : 'bg-[#141b2d]/50 border-gray-800/50 hover:bg-[#141b2d]/80'}`}>
                <div className={missing_percentage < 5 ? "w-6 h-6 rounded-full bg-emerald-500/10 flex items-center justify-center flex-shrink-0 mt-0.5 border border-emerald-500/20" : "w-6 h-6 rounded-full bg-amber-500/10 flex items-center justify-center flex-shrink-0 mt-0.5 border border-amber-500/20"}>
                  {missing_percentage < 5 ? <Check className="w-4 h-4 text-emerald-400" /> : <AlertTriangle className="w-4 h-4 text-amber-400" />}
                </div>
                <div>
                  <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>Completeness Scan</h4>
                  <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {missing_percentage === 0 
                      ? "100% complete dataset. No missing entries found." 
                      : `${missing_percentage}% of data was missing and imputed with median/mode values.`
                    }
                  </p>
                </div>
              </div>

              {/* Checklist Item 4 */}
              <div className={`p-4 border rounded-2xl transition-all duration-200 ${isLightMode ? 'bg-slate-50/50 border-slate-100 hover:bg-slate-100/50' : 'bg-[#141b2d]/50 border-gray-800/50 hover:bg-[#141b2d]/80'}`}>
                <div className={total_outliers < (columns_profile.length * 5) ? "w-6 h-6 rounded-full bg-emerald-500/10 flex items-center justify-center flex-shrink-0 mt-0.5 border border-emerald-500/20" : "w-6 h-6 rounded-full bg-amber-500/10 flex items-center justify-center flex-shrink-0 mt-0.5 border border-amber-500/20"}>
                  {total_outliers < (columns_profile.length * 5) ? <Check className="w-4 h-4 text-emerald-400" /> : <AlertTriangle className="w-4 h-4 text-amber-400" />}
                </div>
                <div>
                  <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>Statistical Outliers</h4>
                  <p className={`text-xs mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                    {total_outliers === 0 
                      ? "Zero severe statistical anomalies flagged." 
                      : `Identified ${total_outliers} values exceeding 1.5x IQR boundaries across fields.`
                    }
                  </p>
                </div>
              </div>

            </div>
          </CardContent>
        </Card>

      </div>

      {/* Dynamic Dataset Optimization Guide Warning Alert */}
      {(() => {
        const numCols = columns_profile.filter(c => c.type === "num");
        const catCols = columns_profile.filter(c => c.type === "cat");
        const dateCols = columns_profile.filter(c => c.type === "date");
        if (numCols.length === 0 || catCols.length === 0 || dateCols.length === 0) {
          return (
            <Card className={`rounded-[28px] border overflow-hidden relative shadow-lg ${
              isLightMode ? "bg-amber-50/50 border-amber-200/60" : "bg-amber-500/5 border-amber-500/10"
            }`}>
              <div className="absolute top-0 left-0 w-1.5 h-full bg-amber-500"></div>
              <CardContent className="p-6 sm:p-8 flex items-start gap-4">
                <div className="p-3 rounded-2xl bg-amber-500/10 text-amber-500 flex-shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="space-y-3 flex-1">
                  <div>
                    <h3 className={`text-md font-extrabold flex items-center gap-1.5 ${isLightMode ? "text-amber-800" : "text-amber-300"}`}>
                      Dataset Optimization Guide
                    </h3>
                    <p className={`text-xs mt-0.5 ${isLightMode ? "text-slate-500" : "text-slate-400"}`}>
                      Your dataset is missing some core column types. The platform has adapted its engines with fallback functions, but some advanced features are currently deactivated:
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3">
                    {dateCols.length === 0 && (
                      <div className={`p-4 rounded-xl border text-xs ${
                        isLightMode ? "bg-white border-slate-200 text-slate-600" : "bg-[#141b2d]/40 border-gray-800 text-slate-400"
                      }`}>
                        <strong className="text-amber-500 uppercase tracking-wide block mb-1">📅 No Temporal Dates</strong>
                        Chronological line/area trend lines and AutoML forecasting models are disabled. Visual canvas will fall back to category groupings.
                      </div>
                    )}
                    {numCols.length === 0 && (
                      <div className={`p-4 rounded-xl border text-xs ${
                        isLightMode ? "bg-white border-slate-200 text-slate-600" : "bg-[#141b2d]/40 border-gray-800 text-slate-400"
                      }`}>
                        <strong className="text-amber-500 uppercase tracking-wide block mb-1">📈 No Numeric Metrics</strong>
                        Mathematical sum/mean aggregates and AutoML regression models are deactivated. Visual panels and charts will fall back to counting label occurrences.
                      </div>
                    )}
                    {catCols.length === 0 && (
                      <div className={`p-4 rounded-xl border text-xs ${
                        isLightMode ? "bg-white border-slate-200 text-slate-600" : "bg-[#141b2d]/40 border-gray-800 text-slate-400"
                      }`}>
                        <strong className="text-amber-500 uppercase tracking-wide block mb-1">🏷️ No Categories</strong>
                        Categorical segment filters, distribution charts (Pie/Treemap), and classification targets are disabled. Canvas will focus on numeric scatter relationships.
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        }
        return null;
      })()}

      {/* Middle Section: Column Profiler Table */}
      <Card className={`rounded-[32px] overflow-hidden border shadow-xl transition-all duration-300 ${isLightMode ? 'bg-white border-slate-200 shadow-slate-100/40' : 'glass-panel border-gray-800'}`}>
        <CardContent className="p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
            <div>
              <h3 className={`text-xl font-bold flex items-center gap-2 ${isLightMode ? 'text-slate-800' : 'text-white'}`}>
                <Columns className="w-5 h-5 text-indigo-400" /> Schema Explorer & Column Profiler
              </h3>
              <p className={`text-sm mt-0.5 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Profiles ranges, counts, mode occurrences, and datatypes.</p>
            </div>
            
            {/* Search Input */}
            <input 
              type="text" 
              placeholder="Search column schema..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`px-4 py-2 border rounded-full text-sm w-full sm:w-64 focus:outline-none focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/30 transition-all ${
                isLightMode 
                  ? 'border-slate-200 bg-white text-slate-900 placeholder-slate-400 shadow-sm' 
                  : 'border-gray-800 bg-[#141b2d]/60 text-white placeholder-slate-500'
              }`}
            />
          </div>

          <div className={`overflow-x-auto rounded-2xl border ${isLightMode ? 'border-slate-200' : 'border-gray-800/80'}`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`border-b text-xs font-bold uppercase tracking-wider ${isLightMode ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-[#141b2d]/70 border-gray-800 text-slate-400'}`}>
                  <th className="py-4 px-6">Column</th>
                  <th className="py-4 px-6">Data Type</th>
                  <th className="py-4 px-6">Completeness</th>
                  <th className="py-4 px-6">Summary / Quick Stats</th>
                </tr>
              </thead>
              <tbody className={`divide-y text-sm ${isLightMode ? 'divide-slate-200/80' : 'divide-gray-800'}`}>
                {filteredColumns.map((col, idx) => (
                  <tr key={idx} className={`transition-colors duration-150 border-b ${isLightMode ? 'hover:bg-slate-50/50 border-slate-100' : 'hover:bg-[#141b2d]/30 border-gray-800'}`}>
                    <td className={`py-4 px-6 font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>{col.name}</td>
                    <td className="py-4 px-6">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold uppercase tracking-wider ${
                        col.type === "num" 
                          ? "bg-blue-500/10 text-blue-500 dark:text-blue-400 border border-blue-500/20" 
                          : col.type === "cat" 
                            ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20" 
                            : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                      }`}>
                        {col.type}
                      </span>
                      {col.is_id && (
                        <span className={`ml-2 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${isLightMode ? 'bg-slate-100 border-slate-200 text-slate-500' : 'bg-gray-800 border-gray-700 text-slate-400'}`}>
                          ID
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        <div className={`w-24 rounded-full h-2 overflow-hidden flex-shrink-0 border ${isLightMode ? 'bg-slate-100 border-slate-200' : 'bg-gray-900 border-gray-800'}`}>
                          <div 
                            className={`h-full rounded-full ${col.completeness >= 98 ? "bg-emerald-500" : col.completeness >= 80 ? "bg-amber-500" : "bg-rose-500"}`} 
                            style={{ width: `${col.completeness}%` }}
                          />
                        </div>
                        <span className={`font-semibold ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>{col.completeness}%</span>
                      </div>
                    </td>
                    <td className={`py-4 px-6 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                      {col.type === "num" && col.stats && (
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-1 text-xs">
                          <div>Median: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.median}</span></div>
                          <div>Min: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.min}</span></div>
                          <div>Max: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.max}</span></div>
                          <div className={col.stats.outliers && col.stats.outliers > 0 ? "text-amber-500 font-bold" : ""}>
                            Outliers: <span className="font-bold">{col.stats.outliers || 0}</span>
                          </div>
                        </div>
                      )}
                      
                      {col.type === "cat" && col.stats && (
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                          <div>Unique: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.cardinality} values</span></div>
                          <div>Top Value: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>"{col.stats.mode}"</span> <span className={isLightMode ? 'text-slate-500' : 'text-slate-500'}>({col.stats.mode_pct}%)</span></div>
                        </div>
                      )}
                      
                      {col.type === "date" && col.stats && (
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                          <div>Span: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.min}</span> to <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.max}</span></div>
                          <div>Duration: <span className={`font-bold ${isLightMode ? 'text-slate-800' : 'text-slate-200'}`}>{col.stats.range_days} days</span></div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Bottom Section: Risk scan details & Quick Launch */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Risk Scanner */}
        <Card className={`rounded-[32px] overflow-hidden p-8 flex flex-col justify-between border shadow-xl transition-all duration-300 ${isLightMode ? 'bg-white border-slate-200 shadow-slate-100/40' : 'glass-panel border-gray-800'}`}>
          <CardContent className="p-0 space-y-4">
            <h3 className={`text-lg font-bold flex items-center gap-2 ${isLightMode ? 'text-slate-800' : 'text-white'}`}>
              <ShieldAlert className="w-5 h-5 text-indigo-500 animate-pulse animate-duration-1000" /> Statistical Risk Scan
            </h3>
            
            {anomalies.length === 0 ? (
              <div className={`py-8 text-center space-y-2 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
                <p className={`text-sm font-semibold ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>Perfect Distribution</p>
                <p className="text-xs">No critical skewness or high ID anomalies detected.</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[220px] overflow-y-auto pr-2">
                {anomalies.map((anom, idx) => (
                  <div 
                    key={idx} 
                    className={`p-3 rounded-xl border text-xs leading-relaxed flex gap-2 ${
                      anom.severity === "high" 
                        ? "bg-rose-500/10 border-rose-500/20 text-rose-600 dark:text-rose-300" 
                        : anom.severity === "medium"
                          ? "bg-amber-500/10 border-amber-500/20 text-amber-700 dark:text-amber-300"
                          : isLightMode 
                            ? "bg-slate-50 border-slate-100 text-slate-600"
                            : "bg-gray-800/50 border-gray-700/50 text-slate-300"
                    }`}
                  >
                    <AlertOctagon className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-500" />
                    <div>
                      <span className="font-bold uppercase mr-1">[{anom.type}]</span>
                      {anom.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Quick-Launch Shortcuts */}
        <Card className={`rounded-[32px] lg:col-span-2 p-8 overflow-hidden border shadow-xl transition-all duration-300 ${isLightMode ? 'bg-white border-slate-200 shadow-slate-100/40' : 'glass-panel border-gray-800'}`}>
          <CardContent className="p-0 space-y-6">
            <h3 className={`text-lg font-bold flex items-center gap-2 ${isLightMode ? 'text-slate-800' : 'text-white'}`}>
              <Sparkles className="w-5 h-5 text-indigo-500" /> AI-Suggested Workflows
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              
              {/* Dynamic Option 1: Chronological/Date */}
              {recommendations.temporal.length > 0 && recommendations.targets.length > 0 && (
                <TiltCard className="h-full">
                  <button 
                    onClick={() => onQuickAction(`Forecast the overall trend of ${recommendations.targets[0]} over ${recommendations.temporal[0]} step-by-step`)}
                    className={`w-full flex items-center justify-between text-left p-4 rounded-2xl group transition-all duration-200 border ${
                      isLightMode 
                        ? 'bg-slate-50 hover:bg-indigo-50/50 border-slate-200 hover:border-indigo-400/50' 
                        : 'bg-indigo-500/5 hover:bg-indigo-500/10 border-indigo-500/20 hover:border-indigo-500/40'
                    }`}
                  >
                    <div>
                      <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>Trend Forecasting</h4>
                      <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Project `{recommendations.targets[0]}` chronologically over `{recommendations.temporal[0]}`.</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-indigo-500 transform group-hover:translate-x-1 transition-transform" />
                  </button>
                </TiltCard>
              )}

              {/* Dynamic Option 2: Categorical Driver */}
              {recommendations.dimensions.length > 0 && recommendations.targets.length > 0 && (
                <TiltCard className="h-full">
                  <button 
                    onClick={() => onQuickAction(`Compare the distribution of ${recommendations.targets[0]} across different ${recommendations.dimensions[0]} levels in a chart`)}
                    className={`w-full flex items-center justify-between text-left p-4 rounded-2xl group transition-all duration-200 border ${
                      isLightMode 
                        ? 'bg-slate-50 hover:bg-indigo-50/50 border-slate-200 hover:border-indigo-400/50' 
                        : 'bg-indigo-500/5 hover:bg-indigo-500/10 border-indigo-500/20 hover:border-indigo-500/40'
                    }`}
                  >
                    <div>
                      <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>Category Segmenter</h4>
                      <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Analyze `{recommendations.targets[0]}` sliced by `{recommendations.dimensions[0]}` groups.</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-indigo-500 transform group-hover:translate-x-1 transition-transform" />
                  </button>
                </TiltCard>
              )}

              {/* Dynamic Option 3: Correlation Driver */}
              {recommendations.targets.length > 0 && (
                <TiltCard className="h-full">
                  <button 
                    onClick={() => onQuickAction(`Explain the primary statistical drivers and anomalies affecting our ${recommendations.targets[0]}`)}
                    className={`w-full flex items-center justify-between text-left p-4 rounded-2xl group transition-all duration-200 border ${
                      isLightMode 
                        ? 'bg-slate-50 hover:bg-indigo-50/50 border-slate-200 hover:border-indigo-400/50' 
                        : 'bg-indigo-500/5 hover:bg-indigo-500/10 border-indigo-500/20 hover:border-indigo-500/40'
                    }`}
                  >
                    <div>
                      <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>Driver Overview</h4>
                      <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Explain the key variables influencing `{recommendations.targets[0]}`.</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-indigo-500 transform group-hover:translate-x-1 transition-transform" />
                  </button>
                </TiltCard>
              )}

              {/* Dynamic Option 4: General Analytics */}
              <TiltCard className="h-full">
                <button 
                  onClick={() => onQuickAction("Provide an executive-level summary and statistical health report of this entire dataset")}
                  className={`w-full flex items-center justify-between text-left p-4 rounded-2xl group transition-all duration-200 border ${
                    isLightMode 
                      ? 'bg-slate-50 hover:bg-indigo-50/50 border-slate-200 hover:border-indigo-400/50' 
                      : 'bg-indigo-500/5 hover:bg-indigo-500/10 border-indigo-500/20 hover:border-indigo-500/40'
                  }`}
                >
                  <div>
                    <h4 className={`text-sm font-bold ${isLightMode ? 'text-slate-800' : 'text-white'}`}>Executive Intelligence Brief</h4>
                    <p className={`text-xs mt-1 ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>Generate a text analysis summary from a senior analyst perspective.</p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-indigo-500 transform group-hover:translate-x-1 transition-transform" />
                </button>
              </TiltCard>

            </div>
          </CardContent>
        </Card>

      </div>

    </div>
  );
}
