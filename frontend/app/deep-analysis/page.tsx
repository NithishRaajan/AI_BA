"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Sparkles, UploadCloud, ArrowUpRight } from "lucide-react";
import Chatbot from "@/components/Chatbot";
import DeepAnalysisStudio from "@/components/DeepAnalysisStudio";
export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'chat' | 'studio'>('chat');

  useEffect(() => {
    document.title = "Asyst | Data Intelligence";
  }, []);

  const handleUpload = async () => {
    if (!file) return;
    setLoading(true);
    setUploadError(null);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const response = await fetch("http://localhost:8000/api/upload", { method: "POST", body: formData });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.detail || "Upload failed. Please check the file and try again.");
      }
      setResults(data);
    } catch (error) {
      console.error("Error uploading file:", error);
      setUploadError(error instanceof Error ? error.message : "Could not reach the analysis server. Is the backend running?");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#fafbfc] text-[#111827] font-sans relative overflow-x-hidden pb-24">
      
      {/* Background decoration */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none opacity-[0.4]">
        <div className="absolute top-[-20%] left-[10%] w-[150%] h-[150%] rounded-full border border-gray-200/60" style={{ transform: 'scale(1.5) rotate(15deg)'}}></div>
        <div className="absolute top-[20%] left-[-10%] w-[120%] h-[120%] rounded-full border border-gray-200/60" style={{ transform: 'scale(1.2) rotate(-10deg)'}}></div>
      </div>

      <nav className="w-full flex justify-between items-center px-8 py-6 relative z-10 max-w-7xl mx-auto">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 bg-indigo-600 rounded-md rotate-45 flex items-center justify-center">
             <div className="w-2 h-2 bg-white rounded-sm -rotate-45"></div>
          </div>
          <span className="text-xl font-bold tracking-tight">Asyst</span>
        </div>
      </nav>

      <div className="container mx-auto max-w-5xl relative z-10 pt-16 md:pt-24 px-6">
        
        {/* Upload Section */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <h1 className="text-5xl md:text-7xl font-semibold tracking-tighter text-[#111827] leading-[1.1] mb-6">
            Know your business.<br/>Predict your future.
          </h1>
          <p className="text-lg md:text-xl text-gray-500 leading-relaxed max-w-2xl mx-auto mb-10">
            Transform raw data into instant, actionable insights. No complex queries—just upload, ask, and act.
          </p>

          <div className="inline-flex flex-col sm:flex-row items-center bg-white p-2 rounded-full border border-gray-200 shadow-sm w-full max-w-lg mx-auto">
            <div className="flex-1 w-full relative flex items-center pl-6 h-14 overflow-hidden group">
              <UploadCloud className="text-gray-400 w-5 h-5 mr-3 z-10 pointer-events-none" />
              <span className="text-gray-600 font-medium text-sm md:text-base z-10 pointer-events-none truncate pr-4">
                {file ? file.name : "Click here to upload (.csv, .xlsx)"}
              </span>
              <input type="file" accept=".csv, .xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20" />
            </div>
            <Button onClick={handleUpload} disabled={!file || loading} className="h-14 px-8 rounded-full bg-[#111827] hover:bg-black text-white transition-all z-30">
              {loading ? "Analyzing..." : "Initialize Engine"}
            </Button>
          </div>
          {uploadError && (
            <p role="alert" className="mt-3 text-sm font-medium text-red-600">{uploadError}</p>
          )}
        </div>

        {/* Dynamic Content (Once File is Uploaded) */}
        {results && (
          <div className="space-y-8 mt-20">
            
            {/* KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {results.kpis.map((kpi: any, idx: number) => (
                <Card key={idx} className="bg-white border border-gray-100 shadow-sm rounded-[24px]">
                  <CardContent className="p-6 md:p-8">
                    <p className="text-sm font-medium text-gray-500 mb-2">{kpi.label}</p>
                    <div className="flex items-end justify-between">
                      <h3 className="text-3xl font-bold tracking-tight">{kpi.value}</h3>
                      {idx > 0 && idx < 3 && <div className="flex items-center gap-1 bg-emerald-50 text-emerald-600 px-2 py-1 rounded-full text-xs font-semibold mb-1"><ArrowUpRight className="w-3 h-3"/> +5.2%</div>}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* AI Insight */}
            <div className="bg-white border border-indigo-100 rounded-[24px] p-8 shadow-sm flex items-start gap-5 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500"></div>
              <div className="bg-indigo-50 p-3 rounded-2xl"><Sparkles className="w-6 h-6 text-indigo-600" /></div>
              <div>
                <h4 className="text-lg font-bold mb-1">AI Discovery</h4>
                <p className="text-gray-600 text-md leading-relaxed">{results.insight}</p>
              </div>
            </div>

            {/* TAB NAVIGATION */}
            <div className="flex justify-center mt-12 mb-6">
              <div className="bg-gray-200/50 p-1 rounded-full inline-flex">
                <button onClick={() => setActiveTab('chat')} className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all ${activeTab === 'chat' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-500 hover:text-gray-900'}`}>
                  Phase 1: BI Copilot
                </button>
                <button onClick={() => setActiveTab('studio')} className={`px-6 py-2.5 rounded-full text-sm font-semibold transition-all ${activeTab === 'studio' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-500 hover:text-gray-900'}`}>
                  Phase 2: Deep Analysis Studio
                </button>
              </div>
            </div>

            {/* COMPONENT RENDERER */}
            <Card className="border border-gray-100 bg-white shadow-sm rounded-[32px] overflow-hidden">
              <CardContent className="p-0">
                {activeTab === 'chat' ? (
                  <Chatbot suggestedPrompts={results.suggested_prompts} />
                ) : (
                  <DeepAnalysisStudio />
                )}
              </CardContent>
            </Card>

          </div>
        )}
      </div>
    </main>
  );
}