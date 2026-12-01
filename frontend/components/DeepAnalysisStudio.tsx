"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Activity, Database } from "lucide-react";

export default function DeepAnalysisStudio() {
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [activeStage, setActiveStage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const runDeepAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('http://localhost:8000/api/regression/run', { method: 'POST' });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || 'Pipeline execution failed');
      }
      const data = await response.json();
      setResults(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-8 sm:p-10 bg-[#fafbfc] min-h-[500px]">
      <div className="flex justify-between items-center mb-8 border-b border-gray-100 pb-6">
        <div>
          <h2 className="text-2xl font-bold text-[#111827] flex items-center gap-2">
            <Activity className="w-6 h-6 text-indigo-600"/> Deep Analysis Pipeline
          </h2>
          <p className="text-gray-500 mt-1">Automated Machine Learning & Statistical Regression Studio</p>
        </div>
        <Button 
          onClick={runDeepAnalysis}
          disabled={loading}
          className="px-8 py-6 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition-all shadow-md"
        >
          {loading ? 'Running Computations...' : 'Execute Full Pipeline'}
        </Button>
      </div>

      {error && <div className="mb-6 p-4 bg-red-50 text-red-600 rounded-2xl border border-red-100">{error}</div>}

      {!results && !loading && !error && (
        <div className="text-center py-20 text-gray-400 flex flex-col items-center">
          <Database className="w-12 h-12 mb-4 opacity-50" />
          <p>Pipeline ready. Click execute to begin mathematical analysis.</p>
        </div>
      )}

      {results && (
        <div className="flex flex-col md:flex-row gap-8">
          <div className="w-full md:w-1/4 flex flex-col gap-2">
            {[
              { id: 1, label: '1. Correlation & SLR' },
              { id: 2, label: '2. Baseline MLR' },
              { id: 3, label: '3. Feature Reduction' },
              { id: 4, label: '4. ML Benchmarking' },
              { id: 5, label: '5. Executive Briefing' }
            ].map((stage) => (
              <button
                key={stage.id}
                onClick={() => setActiveStage(stage.id)}
                className={`text-left px-5 py-4 rounded-[16px] font-medium ${
                  activeStage === stage.id ? 'bg-indigo-50 text-indigo-700 border border-indigo-100' : 'text-gray-600 hover:bg-white'
                }`}
              >
                {stage.label}
              </button>
            ))}
          </div>

          <div className="w-full md:w-3/4 bg-white p-6 md:p-8 rounded-[24px] border border-gray-100 shadow-sm min-h-[400px]">
            <h3 className="text-xl font-bold mb-6 text-[#111827]">Stage {activeStage} Output</h3>
            <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100 overflow-x-auto">
              <pre className="text-sm text-gray-700 font-mono">
                {JSON.stringify(results[`stage${activeStage}`], null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}