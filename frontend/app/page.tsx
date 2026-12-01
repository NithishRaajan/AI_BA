"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Sparkles, UploadCloud, ArrowUpRight } from "lucide-react";
import Chatbot from "@/components/Chatbot";
import StatisticalStudio from "@/components/StatisticalStudio";
import DiagnosticsPanel from "@/components/DiagnosticsPanel";
import TiltCard from "@/components/TiltCard";
import MLStudio from "@/components/MLStudio";
import ChartBuilder from "@/components/ChartBuilder";

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'diagnostics' | 'chat' | 'stats' | 'ml' | 'canvas'>('diagnostics');
  const [chatbotPrompt, setChatbotPrompt] = useState("");
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    document.title = "Asyst | Data Intelligence";
  }, []);

  // Scroll listener to toggle sticky layout morphing
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 80) {
        setScrolled(true);
      } else {
        setScrolled(false);
      }
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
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
      setActiveTab('diagnostics');
      setChatbotPrompt("");
    } catch (error) {
      console.error("Error uploading file:", error);
      setUploadError(error instanceof Error ? error.message : "Could not reach the analysis server. Is the backend running?");
    } finally {
      setLoading(false);
    }
  };

  // Instant upload on file-swap drop trigger
  useEffect(() => {
    if (file && results) {
      handleUpload();
    }
  }, [file]);

  const handleQuickAction = (prompt: string) => {
    setChatbotPrompt(prompt);
    setActiveTab('chat');
  };


  const isLightMode = true;
  const isDashboardActive = results !== null;

  return (
    <main className={`min-h-screen relative overflow-x-hidden pb-24 transition-colors duration-500 ${
      isDashboardActive 
        ? 'bg-white text-[#1e2230]' 
        : 'bg-[#f4f6fa] text-[#1e2230]'
    }`}>
      
      {/* Ambient background glows */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[20%] w-[600px] h-[600px] rounded-full bg-indigo-200/20 blur-[120px]"></div>
        <div className="absolute bottom-[20%] right-[10%] w-[500px] h-[500px] rounded-full bg-emerald-200/10 blur-[100px]"></div>
      </div>

      {/* Persistent top header with zero layout shift on scroll */}
      <nav className={`w-full fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        scrolled 
          ? 'glass-panel py-3.5 px-8 bg-white/90 border-b border-slate-200 shadow-lg shadow-slate-200/30' 
          : 'bg-transparent py-6 px-8 border-b border-transparent'
      }`}>
        <div className="max-w-[1600px] mx-auto flex justify-between items-center w-full">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-indigo-600 rounded-md rotate-45 flex items-center justify-center shadow-lg shadow-indigo-600/50 flex-shrink-0">
               <div className="w-2.5 h-2.5 bg-white rounded-sm -rotate-45"></div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black tracking-tight text-[#1e2230] glow-text-purple">Asyst</span>
              <span className="text-xs sm:text-sm font-semibold border-l border-slate-200 pl-2.5 mt-0.5 uppercase tracking-wider text-slate-500">
                AI Data Analyst
              </span>
            </div>
          </div>

          {/* Sticky Quick-Swap File Dropzone Pill */}
          {results && (
            <div className="relative group flex items-center border border-slate-200 hover:border-indigo-400 bg-white hover:bg-indigo-50 rounded-full py-1.5 pl-4 pr-3 text-xs text-slate-700 hover:text-indigo-600 transition-all duration-200 cursor-pointer shadow-md">
              <UploadCloud className="w-3.5 h-3.5 mr-2 text-indigo-500" />
              <span className="font-bold truncate max-w-[120px]">{file ? file.name : "Swap File"}</span>
              <input 
                type="file" 
                accept=".csv, .xlsx" 
                onChange={(e) => {
                  const newFile = e.target.files?.[0];
                  if (newFile) setFile(newFile);
                }} 
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" 
              />
            </div>
          )}
        </div>
      </nav>

      {/* Conditionally center and zoom the onboarding page if no results are loaded */}
      <div className={`w-full max-w-[95%] lg:max-w-7xl xl:max-w-[1600px] mx-auto relative z-10 px-6 transition-all duration-500 ${
        results === null 
          ? 'min-h-[85vh] flex flex-col justify-center items-center pt-24' 
          : 'pt-24 md:pt-32'
      }`}>
        
        {/* Scroll Collapsing / Centered Hero Section */}
        <div className={`transition-all duration-500 ease-in-out overflow-hidden text-center w-full max-w-4xl mx-auto ${
          (scrolled && results) ? 'max-h-0 opacity-0 mb-0 pointer-events-none' : 'max-h-[600px] opacity-100 mb-16'
        }`}>
          <h1 className="font-extrabold tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-[#1e2230] via-[#2f3548] to-[#5c62ec] leading-[1.1] mb-6 glow-text-purple text-6xl md:text-8xl transition-all duration-300">
            Know your business.<br/>Predict your future.
          </h1>
          <p className="text-[#5c637a] leading-relaxed mx-auto mb-10 text-xl md:text-2xl max-w-3xl transition-all duration-300">
            Transform raw data into instant, actionable insights. No complex queries—just upload, ask, and act.
          </p>

          <div className="inline-flex flex-col sm:flex-row items-center bg-white/80 backdrop-blur-md p-2 rounded-full border border-slate-200/80 shadow-2xl w-full mx-auto focus-within:border-indigo-400 transition-all duration-300 max-w-xl p-3">
            <div className="flex-1 w-full relative flex items-center pl-6 h-14 overflow-hidden group">
              <UploadCloud className="text-indigo-500 w-5 h-5 mr-3 z-10 pointer-events-none group-hover:scale-110 transition-transform duration-200" />
              <span className="text-slate-600 font-medium text-sm md:text-base z-10 pointer-events-none truncate pr-4">
                {file ? file.name : "Click here to upload (.csv, .xlsx)"}
              </span>
              <input type="file" accept=".csv, .xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20" />
            </div>
            <Button onClick={handleUpload} disabled={!file || loading} className="h-14 px-8 rounded-full bg-[#5c62ec] hover:bg-[#4b51cc] text-white transition-all z-30 glow-btn-indigo font-bold disabled:bg-slate-100 disabled:text-slate-400">
              {loading ? "Analyzing..." : "Initialize Engine"}
            </Button>
          </div>
          {uploadError && (
            <p role="alert" className="mt-3 text-sm font-medium text-red-600">{uploadError}</p>
          )}
        </div>

        {/* Dynamic Content (Once File is Uploaded) */}
        {results && (
          <div className="space-y-8 mt-20 w-full">
            
            {/* 3D Holographic Card Centered Tilting Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
              {results.kpis.map((kpi: any, idx: number) => (
                <TiltCard key={idx} className="h-full">
                  <Card className="glass-panel border-transparent h-full shadow-xl flex flex-col justify-center">
                    <CardContent className="p-6 md:p-8 flex flex-col items-center justify-center text-center">
                      <p className="text-xs sm:text-sm font-bold uppercase tracking-wider mb-2 transition-colors duration-300 text-slate-500">{kpi.label}</p>
                      <h3 className="text-3xl sm:text-4xl font-extrabold tracking-tight transition-colors duration-300 text-slate-900">{kpi.value}</h3>
                    </CardContent>
                  </Card>
                </TiltCard>
              ))}
            </div>

            {/* AI Insight */}
            <div className="border rounded-[24px] p-8 shadow-xl flex items-start gap-5 relative overflow-hidden transition-all duration-300 bg-white/80 border-slate-200 shadow-slate-100/50">
              <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500"></div>
              <div className="bg-indigo-500/10 p-3 rounded-2xl"><Sparkles className="w-6 h-6 text-indigo-500" /></div>
              <div>
                <h4 className="text-lg font-bold mb-1 transition-colors duration-300 text-slate-900">AI Discovery</h4>
                <p className="text-md leading-relaxed transition-colors duration-300 text-slate-600 whitespace-pre-line">{results.insight}</p>
              </div>
            </div>

            {/* TAB NAVIGATION */}
            <div className="flex justify-center mt-12 mb-6">
              <div className="border p-1.5 rounded-full inline-flex backdrop-blur-md transition-colors duration-300 bg-white/85 border-slate-200">
                <button 
                  onClick={() => setActiveTab('diagnostics')} 
                  className={`px-6 py-2.5 rounded-full text-sm font-bold transition-all ${
                    activeTab === 'diagnostics' 
                      ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 animate-pulse' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}>
                  Data Profile
                </button>
                <button 
                  onClick={() => setActiveTab('chat')} 
                  className={`px-6 py-2.5 rounded-full text-sm font-bold transition-all ${
                    activeTab === 'chat' 
                      ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}>
                  BI Copilot
                </button>
                <button 
                  onClick={() => setActiveTab('stats')} 
                  className={`px-6 py-2.5 rounded-full text-sm font-bold transition-all ${
                    activeTab === 'stats' 
                      ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}>
                  Statistical Engine
                </button>
                <button 
                  onClick={() => setActiveTab('ml')} 
                  className={`px-6 py-2.5 rounded-full text-sm font-bold transition-all ${
                    activeTab === 'ml' 
                      ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}>
                  AutoML Predictor
                </button>
                <button 
                  onClick={() => setActiveTab('canvas')} 
                  className={`px-6 py-2.5 rounded-full text-sm font-bold transition-all ${
                    activeTab === 'canvas' 
                      ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30' 
                      : 'text-slate-500 hover:text-slate-800'
                  }`}>
                  Visual Canvas
                </button>
              </div>
            </div>

            {/* COMPONENT RENDERER */}
            <Card className="border backdrop-blur-xl shadow-2xl rounded-[32px] overflow-hidden transition-all duration-300 border-slate-200/80 bg-white/50 shadow-slate-200/40">
              <CardContent className="p-0">
                {activeTab === 'diagnostics' && results.diagnostics && (
                  <DiagnosticsPanel data={results.diagnostics} onQuickAction={handleQuickAction} isLightMode={isLightMode} />
                )}
                {activeTab === 'chat' && (
                  <Chatbot suggestedPrompts={results.suggested_prompts} initialPrompt={chatbotPrompt} isLightMode={isLightMode} />
                )}
                {activeTab === 'stats' && (
                  <StatisticalStudio isLightMode={isLightMode} />
                )}
                {activeTab === 'ml' && (
                  <MLStudio isLightMode={isLightMode} />
                )}
                {activeTab === 'canvas' && (
                  <ChartBuilder isLightMode={isLightMode} />
                )}
              </CardContent>
            </Card>

          </div>
        )}
      </div>
    </main>
  );
}