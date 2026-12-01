"use client";

import React, { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BarChart, Bar, LineChart, Line, PieChart, Pie, ComposedChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell } from 'recharts';
import { Download, Send, User, Bot } from "lucide-react";
import { toPng } from 'html-to-image';
import jsPDF from 'jspdf';

type ChatMessage = {
  role: "user" | "ai";
  content: string;
  data?: any[];
  chartConfig?: { type: "bar" | "line" | "pie" | "forecast" | "none"; x: string; y: string; };
};

const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#3b82f6', '#8b5cf6', '#ec4899'];

const formatYAxis = (tickItem: any) => {
  if (tickItem === null || tickItem === undefined) return "";
  const valNum = Number(tickItem);
  if (isNaN(valNum)) return String(tickItem);
  if (valNum >= 1000000) return (valNum / 1000000).toFixed(1) + 'M';
  if (valNum >= 1000) return (valNum / 1000).toFixed(1) + 'k';
  return valNum.toFixed(0);
};

const prepareChartData = (raw: any[], config: any) => {
  if (!raw || raw.length === 0) return [];
  const safeNumber = (val: any) => {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    return isNaN(num) ? null : num;
  };

  return raw.map((row, index) => {
    let rawLabel = row[config.x];
    if (rawLabel === undefined) {
        const fallbackKey = Object.keys(row).find(k => k !== 'Historical' && k !== 'Forecast');
        if (fallbackKey) rawLabel = row[fallbackKey];
    }
    let cleanLabel = rawLabel;
    if (typeof rawLabel === 'string') cleanLabel = rawLabel.split('T')[0];

    return {
      ...row,
      cleanX: cleanLabel || `Point ${index}`,
      cleanHistorical: safeNumber(row.Historical !== undefined ? row.Historical : row[config.y]),
      cleanForecast: safeNumber(row.Forecast)
    };
  });
};

export default function Chatbot({ suggestedPrompts = [], initialPrompt = "", isLightMode = false }: { suggestedPrompts?: string[]; initialPrompt?: string; isLightMode?: boolean }) {
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory, chatLoading]);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim() !== "") {
      handleChatSubmit(initialPrompt);
    }
  }, [initialPrompt]);

  const handleChatSubmit = async (overridePrompt?: string) => {
    const promptToUse = overridePrompt || chatInput;
    if (!promptToUse.trim()) return;

    setChatHistory([...chatHistory, { role: "user", content: promptToUse }]);
    setChatInput("");
    setChatLoading(true);

    try {
      const res = await fetch("http://localhost:8000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: promptToUse }),
      });
      const chatData = await res.json();
      
      if (!res.ok) throw new Error(chatData.detail || "Something went wrong.");
      
      setChatHistory(prev => [...prev, { role: "ai", content: chatData.answer, data: chatData.data, chartConfig: chatData.chart_config }]);
    } catch (error: any) {
      setChatHistory(prev => [...prev, { role: "ai", content: `⚠️ Error: ${error.message}` }]);
    } finally {
      setChatLoading(false);
    }
  };

  const exportToPDF = async (elementId: string) => {
    const element = document.getElementById(elementId);
    if (!element) return;
    const btn = element.querySelector('.pdf-btn') as HTMLElement;
    if (btn) btn.style.display = 'none';

    try {
      const imgData = await toPng(element, { quality: 1.0, backgroundColor: '#ffffff', pixelRatio: 2 });
      const pdf = new jsPDF('l', 'mm', 'a4'); 
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (element.offsetHeight * pdfWidth) / element.offsetWidth;
      pdf.addImage(imgData, 'PNG', 0, 10, pdfWidth, pdfHeight);
      pdf.save("Asyst_Intelligence_Brief.pdf");
    } catch (err) {
      console.error("PDF Export failed:", err);
    } finally {
      if (btn) btn.style.display = 'flex'; 
    }
  };

  const renderChart = (data: any[], config: any, msgIndex: number, msgContent: string) => {
    if (!data || data.length === 0 || config.type === "none") return null;
    const cleanData = prepareChartData(data, config);
    const getSafeDomain = (domain: any): [number, number] => [0, Number(domain?.[1] || 0) + (Number(domain?.[1] || 0) * 0.1)];
    const targetId = `insight-report-${msgIndex}`;

    return (
      <div id={targetId} className={`w-full mt-6 glass-panel p-8 rounded-[24px] border shadow-2xl relative group ${
        isLightMode 
          ? 'border-slate-200 shadow-slate-100/50' 
          : 'border-gray-800/80 shadow-[#060913]/30'
      }`}>
        <Button 
          variant="outline" 
          size="sm" 
          className={`absolute top-6 right-6 pdf-btn border opacity-0 group-hover:opacity-100 transition-opacity ${
            isLightMode 
              ? 'text-slate-600 hover:text-slate-900 border-slate-200 hover:bg-slate-50 bg-white shadow-sm' 
              : 'text-slate-400 hover:text-white border-gray-800 hover:bg-[#141b2d]/60 bg-transparent'
          }`} 
          onClick={() => exportToPDF(targetId)}
        >
          <Download className="w-4 h-4 mr-2" /> Export
        </Button>
        <div className={`mb-8 border-b pb-6 ${isLightMode ? 'border-slate-200' : 'border-gray-800'}`}>
          <h4 className={`text-xl font-bold mb-2 ${isLightMode ? 'text-slate-900' : 'text-white'}`}>Data Visualization</h4>
          <p className={`text-sm ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>{msgContent}</p>
        </div>
        <ResponsiveContainer width="100%" height={380}>
           {/* CHART LOGIC */}
           {config.type === "bar" ? (
            <BarChart data={cleanData} margin={{ top: 20, right: 20, left: 10, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isLightMode ? "#e2e8f0" : "#1e293b"}/>
              <XAxis dataKey="cleanX" angle={-45} textAnchor="end" tick={{fontSize: 12, fill: isLightMode ? '#475569' : '#94a3b8'}} height={60} axisLine={false} tickLine={false} />
              <YAxis tick={{fontSize: 12, fill: isLightMode ? '#475569' : '#94a3b8'}} width={50} tickFormatter={formatYAxis} domain={getSafeDomain} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={isLightMode ? { backgroundColor: '#fff', borderColor: '#e2e8f0', color: '#0f172a' } : { backgroundColor: '#0d1222', borderColor: '#1e293b', color: '#fff' }} />
              <Bar dataKey="cleanHistorical" fill="#6366f1" radius={[6, 6, 0, 0]} maxBarSize={50} />
            </BarChart>
          ) : config.type === "line" ? (
            <LineChart data={cleanData} margin={{ top: 20, right: 20, left: 10, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isLightMode ? "#e2e8f0" : "#1e293b"}/>
              <XAxis dataKey="cleanX" angle={-45} textAnchor="end" tick={{fontSize: 12, fill: isLightMode ? '#475569' : '#94a3b8'}} height={60} axisLine={false} tickLine={false} />
              <YAxis tick={{fontSize: 12, fill: isLightMode ? '#475569' : '#94a3b8'}} width={50} tickFormatter={formatYAxis} domain={getSafeDomain} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={isLightMode ? { backgroundColor: '#fff', borderColor: '#e2e8f0', color: '#0f172a' } : { backgroundColor: '#0d1222', borderColor: '#1e293b', color: '#fff' }} />
              <Line type="monotone" dataKey="cleanHistorical" stroke="#6366f1" strokeWidth={4} />
            </LineChart>
          ) : config.type === "forecast" ? (
            <ComposedChart data={cleanData} margin={{ top: 20, right: 20, left: 10, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isLightMode ? "#e2e8f0" : "#1e293b"}/>
              <XAxis dataKey="cleanX" angle={-45} textAnchor="end" tick={{fontSize: 12, fill: isLightMode ? '#475569' : '#94a3b8'}} height={60} axisLine={false} tickLine={false} />
              <YAxis tick={{fontSize: 12, fill: isLightMode ? '#475569' : '#94a3b8'}} width={50} tickFormatter={formatYAxis} domain={getSafeDomain} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={isLightMode ? { backgroundColor: '#fff', borderColor: '#e2e8f0', color: '#0f172a' } : { backgroundColor: '#0d1222', borderColor: '#1e293b', color: '#fff' }} />
              <Legend verticalAlign="top" height={36}/>
              <Area type="monotone" name="Historical" dataKey="cleanHistorical" fill="#6366f1" fillOpacity={0.1} stroke="#6366f1" strokeWidth={3} connectNulls />
              <Line type="monotone" name="AI Forecast" dataKey="cleanForecast" stroke="#10b981" strokeWidth={4} strokeDasharray="6 6" connectNulls />
            </ComposedChart>
          ) : config.type === "pie" ? (
            <PieChart margin={{ top: 20, right: 20, left: 20, bottom: 20 }}>
              <Tooltip contentStyle={isLightMode ? { backgroundColor: '#fff', borderColor: '#e2e8f0', color: '#0f172a' } : { backgroundColor: '#0d1222', borderColor: '#1e293b', color: '#fff' }} />
              <Legend />
              <Pie data={cleanData} dataKey="cleanHistorical" nameKey="cleanX" cx="50%" cy="50%" outerRadius={120} innerRadius={80}>
                {cleanData.map((entry, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
              </Pie>
            </PieChart>
          ) : <></>}
        </ResponsiveContainer>
      </div>
    );
  };

  return (
    <>
      <div className={`p-8 sm:p-10 border-b transition-colors duration-300 ${
        isLightMode ? 'bg-[#b8bdcc]/30 border-slate-200/60' : 'bg-[#060913]/30 border-gray-800/80'
      } backdrop-blur-md`}>
        {chatHistory.length === 0 && (
          <div className="mb-2">
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-5">Suggested Workflows</h4>
            <div className="flex flex-wrap gap-3">
              {suggestedPrompts.map((prompt, idx) => (
                <Button 
                  key={idx} 
                  variant="outline" 
                  className={`rounded-full py-6 px-6 shadow-md transition-all duration-200 border ${
                    isLightMode
                      ? 'bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-600 border-slate-200 hover:border-indigo-400'
                      : 'bg-[#0d1222]/80 hover:bg-indigo-600/10 text-slate-300 hover:text-white border-gray-800 hover:border-indigo-500/50'
                  }`}
                  onClick={() => handleChatSubmit(prompt)}
                >
                  {prompt}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-8 max-h-[60vh] min-h-[400px] overflow-y-auto pt-6 pr-4">
          {chatHistory.map((msg, idx) => (
            <div key={idx} className={`flex flex-col max-w-[85%] ${msg.role === 'user' ? 'self-end' : 'self-start w-full'}`}>
              <div className={`flex items-center gap-2 mb-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'ai' && <div className="w-8 h-8 rounded-full bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center"><Bot className="w-4 h-4 text-indigo-500"/></div>}
                <p className="font-bold text-xs text-slate-500 uppercase tracking-wider">{msg.role === 'user' ? 'You' : 'Asyst'}</p>
                {msg.role === 'user' && <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center"><User className="w-4 h-4 text-slate-600"/></div>}
              </div>

              <div className={`p-6 ${
                msg.role === 'user' 
                  ? 'bg-indigo-600 text-white rounded-[24px] rounded-tr-sm shadow-md' 
                  : isLightMode
                    ? 'bg-white border border-slate-200/80 shadow-md text-slate-900 rounded-[24px] rounded-tl-sm'
                    : 'bg-[#0d1222]/80 border border-gray-800 rounded-[24px] rounded-tl-sm shadow-lg text-slate-100'
              }`}>
                {msg.role === 'ai' && msg.chartConfig && msg.chartConfig.type !== "none" ? (
                  renderChart(msg.data || [], msg.chartConfig, idx, msg.content)
                ) : (
                  <p className="text-lg leading-relaxed">{msg.content}</p>
                )}
              </div>
            </div>
          ))}
          {chatLoading && <div className="text-indigo-600 font-bold animate-pulse">Asyst is analyzing...</div>}
          <div ref={messagesEndRef} className="pb-4" />
        </div>
      </div>

      <div className={`p-6 sm:p-8 transition-colors duration-300 ${
        isLightMode ? 'bg-[#b8bdcc]/45' : 'bg-[#090d16]/40'
      } backdrop-blur-md`}>
        <div className="relative flex items-center">
          <Input 
            placeholder="Ask Asyst to visualize data, forecast trends, or summarize..." 
            className={`text-lg py-8 pl-8 pr-40 rounded-full border transition-all duration-300 ${
              isLightMode
                ? 'bg-[#1e2230] border-transparent text-white placeholder-slate-400 focus:border-indigo-400/50'
                : 'bg-[#141b2d]/70 border-gray-800 text-white placeholder-slate-500 focus:border-indigo-500/50'
            }`}
            value={chatInput} 
            onChange={(e) => setChatInput(e.target.value)} 
            onKeyDown={(e) => e.key === 'Enter' && handleChatSubmit()} 
          />
          <Button 
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full h-12 px-8 bg-[#5c62ec] hover:bg-[#4b51cc] text-white glow-btn-indigo font-bold"
            onClick={() => handleChatSubmit()} 
            disabled={chatLoading || !chatInput.trim()}
          >
            <Send className="w-4 h-4 mr-2" /> Send
          </Button>
        </div>
      </div>
    </>
  );
}