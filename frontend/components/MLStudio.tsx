"use client";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Database, Cpu, Sparkles, TrendingUp, Sliders, ChevronDown, Check, Activity, Award } from "lucide-react";
import TiltCard from "@/components/TiltCard";

interface MLStudioProps {
  isLightMode?: boolean;
}

export default function MLStudio({ isLightMode = false }: MLStudioProps) {
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [targetColumn, setTargetColumn] = useState<string>("");
  const [inputs, setInputs] = useState<any>({});
  const [selectedModel, setSelectedModel] = useState<string>("random_forest");
  const [prediction, setPrediction] = useState<any>(null);
  const [predLoading, setPredLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Trigger AutoML Training
  const trainAutoML = async (target?: string) => {
    setLoading(true);
    setError(null);
    try {
      const url = target 
        ? `http://localhost:8000/api/ml/train?target_column=${encodeURIComponent(target)}`
        : "http://localhost:8000/api/ml/train";
      
      const response = await fetch(url, { method: "POST" });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData?.detail || "AutoML training failed.");
      }
      const data = await response.json();
      setResults(data);
      setTargetColumn(data.target);
      
      // Select the winning model (first in ranked leaderboard)
      if (data.leaderboard && data.leaderboard.length > 0) {
        setSelectedModel(data.leaderboard[0].name);
      }

      // Initialize simulator input values with medians/modes
      const initialInputs: any = {};
      data.top_features.forEach((feature: any) => {
        initialInputs[feature.raw_name] = feature.type === "numeric" ? feature.median : feature.mode;
      });
      setInputs(initialInputs);
      
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Run Real-Time Prediction
  const runPrediction = async (currentInputs: any, modelName: string) => {
    if (!results) return;
    setPredLoading(true);
    try {
      const response = await fetch("http://localhost:8000/api/ml/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputs: currentInputs,
          model_name: modelName
        })
      });
      if (!response.ok) throw new Error("Inference execution failed.");
      const data = await response.json();
      setPrediction(data.prediction);
    } catch (err) {
      console.error("Prediction error:", err);
    } finally {
      setPredLoading(false);
    }
  };

  // Trigger prediction when inputs or selected model changes
  useEffect(() => {
    if (results && Object.keys(inputs).length > 0) {
      const delayDebounce = setTimeout(() => {
        runPrediction(inputs, selectedModel);
      }, 150); // Small debounce for range inputs
      return () => clearTimeout(delayDebounce);
    }
  }, [inputs, selectedModel, results]);

  const handleInputChange = (rawName: string, value: any) => {
    setInputs((prev: any) => ({
      ...prev,
      [rawName]: value
    }));
  };

  // Format Helper
  const formatValue = (val: any) => {
    if (typeof val === "number") {
      if (val > 1000) return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
      return val.toFixed(4);
    }
    return String(val);
  };

  return (
    <div className={`p-8 sm:p-10 min-h-[650px] w-full transition-colors duration-500 ${
      isLightMode ? "text-slate-900 bg-white/20" : "text-slate-100 bg-[#0d1222]/10"
    }`}>
      
      {/* Title Header */}
      <div className={`flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-10 border-b pb-8 transition-colors duration-300 ${
        isLightMode ? "border-slate-200/80" : "border-gray-800"
      }`}>
        <div>
          <h2 className={`text-2xl font-extrabold flex items-center gap-2 transition-colors duration-300 ${
            isLightMode ? "text-slate-900" : "text-white"
          }`}>
            <Cpu className="w-6 h-6 text-indigo-500 animate-pulse" /> Phase 3: AutoML Predictor Studio
          </h2>
          <p className={`text-xs mt-1 transition-colors duration-300 ${
            isLightMode ? "text-slate-500" : "text-slate-400"
          }`}>
            Train multiple ensemble pipelines (Ridge, Random Forests, Gradient Boosters) and simulate forecasts in real time.
          </p>
        </div>

        {/* AutoML Controls */}
        {results?.available_columns && (
          <div className="flex flex-wrap items-center gap-4 w-full md:w-auto">
            <div className="flex items-center gap-2">
              <span className={`text-xs font-bold uppercase tracking-wider ${
                isLightMode ? "text-slate-500" : "text-slate-400"
              }`}>Target Column:</span>
              <div className="relative">
                <select 
                  value={targetColumn}
                  onChange={(e) => {
                    setTargetColumn(e.target.value);
                    trainAutoML(e.target.value);
                  }}
                  disabled={loading}
                  className={`appearance-none text-xs font-bold py-2.5 pl-4 pr-10 rounded-full border transition-all cursor-pointer outline-none ${
                    isLightMode 
                      ? "bg-white border-slate-200 text-slate-700 hover:border-indigo-400 shadow-sm" 
                      : "bg-[#141b2d] border-gray-800 text-white hover:border-indigo-500/50"
                  }`}
                >
                  {results.available_columns.map((col: string) => (
                    <option key={col} value={col}>{col}</option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-indigo-400" />
              </div>
            </div>
          </div>
        )}
      </div>

      {error && <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-300 rounded-2xl text-sm font-semibold">{error}</div>}

      {/* 1. INITIAL EMPTY STATE */}
      {!results && !loading && !error && (
        <div className={`text-center py-28 rounded-[24px] border border-dashed transition-all duration-300 ${
          isLightMode 
            ? "bg-white/60 border-slate-200 shadow-sm" 
            : "bg-[#0d1222]/40 border-gray-800 shadow-inner"
        }`}>
          <Database className="w-14 h-14 mb-4 mx-auto opacity-30 text-indigo-500" />
          <h3 className={`text-lg font-bold mb-2 ${isLightMode ? "text-slate-800" : "text-slate-200"}`}>AutoML Predictive Engine Offline</h3>
          <p className={`text-xs max-w-md mx-auto mb-8 leading-relaxed ${isLightMode ? "text-slate-500" : "text-slate-400"}`}>
            Ready to train mathematical models on your features. Click initialize below to auto-select the best target column and kick off the AutoML pipelines.
          </p>
          <Button 
            onClick={() => trainAutoML()} 
            className="px-10 py-6 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold glow-btn-indigo"
          >
            Train AutoML Pipeline
          </Button>
        </div>
      )}

      {/* 2. LOADING STATE (Orbital Loading System) */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-28 text-center">
          <div className="relative w-24 h-24 mb-8">
            {/* Spinning orbital orbits */}
            <div className="absolute inset-0 border-[3px] border-indigo-500/20 rounded-full"></div>
            <div className="absolute inset-0 border-[3px] border-t-indigo-500 border-r-indigo-500/40 rounded-full animate-spin"></div>
            
            <div className="absolute inset-2 border-[3px] border-emerald-500/10 rounded-full"></div>
            <div className="absolute inset-2 border-[3px] border-b-emerald-500 border-l-emerald-500/40 rounded-full animate-spin [animation-duration:1.5s] [animation-direction:reverse]"></div>

            <div className="absolute inset-0 flex items-center justify-center">
              <Cpu className="w-8 h-8 text-indigo-500 animate-pulse" />
            </div>
          </div>
          <h4 className={`text-lg font-bold mb-1 transition-colors duration-300 ${isLightMode ? "text-slate-800" : "text-slate-200"}`}>
            Running Background AutoML Pipelines
          </h4>
          <p className={`text-xs max-w-sm mx-auto animate-pulse transition-colors duration-300 ${
            isLightMode ? "text-slate-500" : "text-slate-400"
          }`}>
            Imputing missing rows, one-hot encoding columns, splitting sets, and fine-tuning Estimators...
          </p>
        </div>
      )}

      {/* 3. CORE RESULTS DASHBOARD */}
      {results && !loading && (
        <div className="space-y-10 animate-fade-in">
          
          {/* Top Info Banner */}
          <div className={`p-4 rounded-2xl border flex items-center gap-3 transition-colors duration-300 ${
            isLightMode 
              ? "bg-indigo-50/50 border-indigo-100 text-indigo-900" 
              : "bg-indigo-500/10 border-indigo-500/20 text-indigo-300"
          }`}>
            <Sparkles className="w-5 h-5 text-indigo-500 flex-shrink-0 animate-bounce" />
            <span className="text-xs font-semibold">
              AutoML engine completed! Successfully identified target variable <strong className="underline uppercase">{results.target}</strong>. 
              The system classified this as a <strong className="uppercase">{results.task_type}</strong> task and compiled the metrics below.
            </span>
          </div>

          {/* AI Narrative Interpreter */}
          {results.ai_interpretation && (
            <Card className={`rounded-[24px] border overflow-hidden relative shadow-lg transition-colors duration-300 ${
              isLightMode ? "bg-[#f5f7ff] border-indigo-100/80 shadow-indigo-50/30" : "glass-panel border-gray-800"
            }`}>
              <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500"></div>
              <CardContent className="p-6 sm:p-8 flex items-start gap-4">
                <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-500 flex-shrink-0">
                  <Sparkles className="w-6 h-6 animate-pulse" />
                </div>
                <div className="space-y-2 flex-1">
                  <h4 className={`text-md font-extrabold transition-colors duration-300 ${isLightMode ? "text-slate-800" : "text-white"}`}>
                    AI Executive Interpretation
                  </h4>
                  <p className={`text-xs leading-relaxed whitespace-pre-line transition-colors duration-300 ${isLightMode ? "text-slate-650" : "text-slate-300"}`}>
                    {results.ai_interpretation}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* A. MODEL LEADERBOARD GRID */}
            <div className={`p-6 sm:p-8 rounded-[24px] border shadow-xl flex flex-col justify-between transition-colors duration-300 ${
              isLightMode ? "bg-white border-slate-200/80 shadow-slate-100/50" : "glass-panel border-gray-800"
            }`}>
              <div className="mb-6">
                <h3 className={`text-lg font-bold flex items-center gap-2 transition-colors duration-300 ${
                  isLightMode ? "text-slate-800" : "text-white"
                }`}>
                  <Award className="w-5 h-5 text-indigo-500" /> Pipeline Estimator Leaderboard
                </h3>
                <p className={`text-xs transition-colors duration-300 ${
                  isLightMode ? "text-slate-500" : "text-slate-400"
                }`}>
                  Model performance evaluated on testing hold-out sets (sorted by overall quality).
                </p>
              </div>

              <div className="space-y-4 flex-1 flex flex-col justify-center">
                {results.leaderboard.map((model: any, idx: number) => {
                  const scorePct = Math.max(0, Math.min(100, model.value * 100));
                  const isWinner = idx === 0;

                  return (
                    <div 
                      key={model.name}
                      onClick={() => setSelectedModel(model.name)}
                      className={`p-4 rounded-2xl border transition-all duration-300 cursor-pointer relative group overflow-hidden ${
                        selectedModel === model.name
                          ? isLightMode
                            ? "bg-indigo-50/60 border-indigo-300 shadow-md shadow-indigo-100/20"
                            : "bg-indigo-600/10 border-indigo-500/50 shadow-lg shadow-[#060913]/30"
                          : isLightMode
                            ? "bg-slate-50/40 border-slate-100 hover:bg-slate-50/80"
                            : "bg-[#141b2d]/30 border-transparent hover:border-gray-800"
                      }`}
                    >
                      {/* Winning Glowing overlay */}
                      {isWinner && (
                        <div className="absolute top-0 right-0 bg-gradient-to-l from-indigo-500/10 to-transparent w-32 h-full pointer-events-none"></div>
                      )}

                      <div className="flex justify-between items-center mb-2.5 relative z-10">
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                            isWinner
                              ? "bg-indigo-500/20 text-indigo-400 border border-indigo-500/30"
                              : "bg-slate-500/10 text-slate-400"
                          }`}>{idx + 1}</span>
                          <span className={`text-sm font-black transition-colors duration-300 ${
                            selectedModel === model.name 
                              ? isLightMode ? "text-indigo-900" : "text-white" 
                              : isLightMode ? "text-slate-700" : "text-slate-300"
                          }`}>{model.label}</span>
                        </div>
                        <div className="text-right">
                          <span className={`text-xs font-semibold ${isLightMode ? "text-slate-400" : "text-slate-500"}`}>{model.metric_name}: </span>
                          <strong className={`text-sm font-black ${
                            isWinner ? "text-emerald-500" : isLightMode ? "text-slate-800" : "text-slate-200"
                          }`}>
                            {model.metric_name.includes("R²") 
                              ? `${(model.value * 100).toFixed(1)}%` 
                              : `${(model.value * 100).toFixed(1)}%`
                            }
                          </strong>
                        </div>
                      </div>

                      {/* Progress Metrics Bar */}
                      <div className="relative w-full h-1.5 bg-slate-500/10 rounded-full overflow-hidden mb-1 z-10">
                        <div 
                          className={`h-full rounded-full transition-all duration-1000 ${
                            isWinner
                              ? "bg-gradient-to-r from-indigo-500 to-indigo-600 shadow-md shadow-indigo-500/50"
                              : "bg-slate-500"
                          }`}
                          style={{ width: `${scorePct}%` }}
                        ></div>
                      </div>

                      <div className="flex justify-between items-center text-[10px] font-semibold text-slate-500 z-10 relative mt-2">
                        <span>{model.details}</span>
                        {isWinner && (
                          <span className="flex items-center gap-0.5 text-indigo-500 uppercase tracking-widest font-bold">
                            <Sparkles className="w-2.5 h-2.5" /> Best Estimator
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* B. FEATURE IMPORTANCE CHART PANEL */}
            <div className={`p-6 sm:p-8 rounded-[24px] border shadow-xl transition-colors duration-300 ${
              isLightMode ? "bg-white border-slate-200/80 shadow-slate-100/50" : "glass-panel border-gray-800"
            }`}>
              <div className="mb-6">
                <h3 className={`text-lg font-bold flex items-center gap-2 transition-colors duration-300 ${
                  isLightMode ? "text-slate-800" : "text-white"
                }`}>
                  <TrendingUp className="w-5 h-5 text-indigo-500" /> Relative Feature Importance
                </h3>
                <p className={`text-xs transition-colors duration-300 ${
                  isLightMode ? "text-slate-500" : "text-slate-400"
                }`}>
                  Overall mathematical weight driving predictions in the champion model (aggregated original variables).
                </p>
              </div>

              {/* Aggregated Horizontal Bars Chart */}
              <div className="space-y-5">
                {results.feature_importances.map((item: any) => (
                  <div key={item.raw_feature} className="space-y-1.5">
                    <div className="flex justify-between items-center text-xs font-bold">
                      <span className={`uppercase tracking-wide transition-colors duration-300 ${
                        isLightMode ? "text-slate-700" : "text-slate-300"
                      }`}>{item.feature}</span>
                      <span className={isLightMode ? "text-indigo-600" : "text-indigo-400"}>{item.importance}%</span>
                    </div>
                    <div className="relative w-full h-3 bg-slate-500/10 rounded-full overflow-hidden">
                      <div 
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500/80 to-indigo-500 transition-all duration-1000 shadow-inner"
                        style={{ width: `${item.importance}%` }}
                      ></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* C. NO-CODE INTERACTIVE PREDICTOR SIMULATOR */}
          <div className={`p-6 sm:p-10 rounded-[32px] border shadow-2xl transition-colors duration-300 ${
            isLightMode ? "bg-white border-slate-200/80 shadow-slate-100/50" : "glass-panel border-gray-800"
          }`}>
            <div className="mb-10 text-center max-w-2xl mx-auto">
              <span className={`text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full border transition-all duration-300 ${
                isLightMode 
                  ? "bg-indigo-50 border-indigo-100 text-indigo-600" 
                  : "bg-indigo-500/10 border-indigo-500/20 text-indigo-400"
              }`}>Simulator Console</span>
              <h3 className={`text-2xl font-black mt-3 transition-colors duration-300 ${
                isLightMode ? "text-slate-800" : "text-white"
              }`}>No-Code Predictive Simulator</h3>
              <p className={`text-xs mt-1 transition-colors duration-300 ${
                isLightMode ? "text-slate-500" : "text-slate-400"
              }`}>
                Drag sliders or tweak categorical selectors below to observe how the active model reacts to dynamic parameter variations in real time.
              </p>
            </div>

            <div className="flex flex-col lg:flex-row gap-10 items-stretch">
              
              {/* Simulator Controllers */}
              <div className="w-full lg:w-3/5 grid grid-cols-1 sm:grid-cols-2 gap-6">
                {results.top_features.map((feature: any) => {
                  const currentValue = inputs[feature.raw_name] ?? (feature.type === "numeric" ? feature.median : feature.mode);

                  return (
                    <div 
                      key={feature.raw_name}
                      className={`p-5 rounded-2xl border transition-colors duration-300 ${
                        isLightMode 
                          ? "bg-slate-50/50 border-slate-100 shadow-sm" 
                          : "bg-[#141b2d]/30 border-gray-800/60"
                      }`}
                    >
                      <label className={`text-xs font-bold uppercase tracking-wider block mb-3 transition-colors duration-300 ${
                        isLightMode ? "text-slate-600" : "text-slate-300"
                      }`}>
                        {feature.name}
                      </label>
                      
                      {feature.type === "numeric" ? (
                        <div className="space-y-3">
                          <div className="flex justify-between items-center text-xs font-bold">
                            <span className="text-slate-500">Min: {formatValue(feature.min)}</span>
                            <span className="text-indigo-500 font-mono text-sm px-2.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/10">
                              {formatValue(currentValue)}
                            </span>
                            <span className="text-slate-500">Max: {formatValue(feature.max)}</span>
                          </div>
                          <input 
                            type="range"
                            min={feature.min}
                            max={feature.max}
                            step={(feature.max - feature.min) / 100}
                            value={currentValue}
                            onChange={(e) => handleInputChange(feature.raw_name, parseFloat(e.target.value))}
                            className="w-full h-1.5 bg-slate-500/10 rounded-lg appearance-none cursor-pointer accent-indigo-600 transition-all focus:outline-none"
                          />
                        </div>
                      ) : (
                        <div className="relative">
                          <select
                            value={currentValue}
                            onChange={(e) => handleInputChange(feature.raw_name, e.target.value)}
                            className={`appearance-none w-full text-xs font-bold py-3 pl-4 pr-10 rounded-xl border transition-all cursor-pointer outline-none ${
                              isLightMode
                                ? "bg-white border-slate-200 text-slate-700 hover:border-indigo-400 shadow-sm"
                                : "bg-[#141b2d] border-gray-800 text-white hover:border-indigo-500/50"
                            }`}
                          >
                            {feature.categories.map((cat: string) => (
                              <option key={cat} value={cat}>{cat}</option>
                            ))}
                          </select>
                          <ChevronDown className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-indigo-500" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Real-Time Prediction Viewport */}
              <div className="w-full lg:w-2/5 flex flex-col">
                <TiltCard className="h-full w-full">
                  <div className={`p-8 rounded-[24px] border h-full flex flex-col justify-between items-center text-center relative overflow-hidden transition-all duration-300 shadow-2xl ${
                    isLightMode 
                      ? "bg-gradient-to-b from-indigo-50/50 to-indigo-100/20 border-indigo-200 shadow-indigo-100/50" 
                      : "bg-gradient-to-b from-[#111728]/90 to-[#0d1222]/90 border-indigo-500/20 shadow-indigo-500/5"
                  }`}>
                    {/* Pulsing overlay */}
                    {predLoading && (
                      <div className="absolute inset-0 bg-[#0d1222]/10 backdrop-blur-[2px] flex items-center justify-center z-20">
                        <Activity className="w-8 h-8 text-indigo-500 animate-spin" />
                      </div>
                    )}

                    {/* Active Model Selector Tag */}
                    <div className="flex flex-wrap justify-center gap-1.5 p-1 rounded-full bg-slate-500/10 border border-slate-500/10 mb-6 max-w-full">
                      {results.leaderboard.map((m: any) => (
                        <button
                          key={m.name}
                          onClick={() => setSelectedModel(m.name)}
                          className={`text-[9px] uppercase tracking-wider font-extrabold px-3 py-1.5 rounded-full transition-all ${
                            selectedModel === m.name
                              ? "bg-indigo-600 text-white shadow"
                              : isLightMode 
                                ? "text-slate-500 hover:text-slate-800"
                                : "text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {m.name.replace(/_/g, ' ')}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2 py-4">
                      <p className={`text-xs font-bold uppercase tracking-widest ${
                        isLightMode ? "text-slate-500" : "text-indigo-400"
                      }`}>
                        Estimated Outcome Forecast
                      </p>
                      <h4 className={`text-md font-bold truncate max-w-[280px] uppercase transition-colors duration-300 ${
                        isLightMode ? "text-slate-700" : "text-slate-400"
                      }`}>
                        {results.target.replace(/_/g, ' ')}
                      </h4>
                    </div>

                    {/* Luminous Glowing Prediction read-out */}
                    <div className="my-6 relative">
                      {/* Luminous Glow ring */}
                      <div className="absolute inset-[-10px] bg-indigo-500/10 blur-[20px] rounded-full animate-pulse"></div>
                      <div className={`text-4xl sm:text-5xl font-black tracking-tighter px-6 py-4 rounded-3xl relative z-10 transition-colors duration-300 ${
                        isLightMode ? "text-indigo-900 bg-white shadow-sm" : "text-white bg-[#060913]/80 border border-gray-800/80 shadow-inner"
                      }`}>
                        {prediction !== null ? formatValue(prediction) : "---"}
                      </div>
                    </div>

                    <div className={`text-[10px] font-semibold leading-relaxed max-w-[250px] ${
                      isLightMode ? "text-slate-400" : "text-slate-500"
                    }`}>
                      Real-time inference generated by the active <strong className="uppercase">{selectedModel.replace(/_/g, ' ')}</strong> pipeline based on 80/20 validation bounds.
                    </div>
                  </div>
                </TiltCard>
              </div>

            </div>
          </div>

        </div>
      )}

    </div>
  );
}
