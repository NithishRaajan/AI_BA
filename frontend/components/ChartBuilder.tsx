"use client";

import React, { useState, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { 
  BarChart as RechartsBarChart, 
  Bar, 
  LineChart as RechartsLineChart, 
  Line, 
  AreaChart as RechartsAreaChart, 
  Area, 
  PieChart as RechartsPieChart, 
  Pie, 
  ScatterChart as RechartsScatterChart, 
  Scatter, 
  RadarChart as RechartsRadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ComposedChart as RechartsComposedChart,
  Treemap as RechartsTreemap,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer, 
  Cell 
} from "recharts";
import { 
  BarChart3, 
  LineChart as LineChartIcon, 
  AreaChart as AreaChartIcon, 
  PieChart as PieChartIcon, 
  Activity, 
  Download, 
  Settings, 
  RefreshCw, 
  Table,
  Sparkles,
  Layers,
  LayoutGrid,
  PieChart,
  Calendar,
  Grid3X3
} from "lucide-react";
import { toPng } from "html-to-image";
import jsPDF from "jspdf";

interface ChartBuilderProps {
  isLightMode?: boolean;
}

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#f43f5e"];

export default function ChartBuilder({ isLightMode = false }: ChartBuilderProps) {
  const [rawData, setRawData] = useState<any[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasNumericCols, setHasNumericCols] = useState(true);

  // Navigation state: builder vs dashboard
  const [viewMode, setViewMode] = useState<"builder" | "dashboard">("builder");

  // Ad-hoc configuration states
  const [chartType, setChartType] = useState<"bar" | "line" | "area" | "scatter" | "pie" | "radar" | "composed" | "treemap">("bar");
  const [xAxis, setXAxis] = useState<string>("");
  const [yAxis, setYAxis] = useState<string>("");
  const [breakdown, setBreakdown] = useState<string>(""); 
  const [aggregation, setAggregation] = useState<"sum" | "average" | "count">("sum");
  const [showTable, setShowTable] = useState(false);

  // AI Power BI Dashboard states
  const [dashboardLayout, setDashboardLayout] = useState<any[]>([]);
  const [dashLoading, setDashLoading] = useState(false);
  const [expandedTileTable, setExpandedTileTable] = useState<number | null>(null);

  // Fetch cleaned rows from backend
  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("http://localhost:8000/api/data");
      if (!response.ok) {
        throw new Error("Ensure a dataset has been initialized first.");
      }
      const resData = await response.json();
      setRawData(resData.data || []);
      const cols: string[] = resData.columns || [];
      setColumns(cols);

      // Guess sensible initial defaults
      if (cols.length > 0) {
        // Detect if there are numeric columns
        const numericCols = cols.filter(c => 
          resData.data.some((row: any) => {
            const val = row[c];
            return val !== null && val !== undefined && typeof val === "number";
          })
        );
        const hasNums = numericCols.length > 0;
        setHasNumericCols(hasNums);

        const xDefault = cols.find(c => 
          c.includes("cat") || c.includes("type") || c.includes("name") || c.includes("date") || c.includes("region")
        ) || cols[0];
        
        const yDefault = cols.find(c => 
          c.includes("sales") || c.includes("profit") || c.includes("amount") || c.includes("total") || c.includes("price") || c.includes("val")
        ) || cols.find(c => c !== xDefault) || cols[0];

        setXAxis(xDefault);
        setYAxis(yDefault);

        const breakdownDefault = cols.find(c => 
          c !== xDefault && c !== yDefault && (c.includes("region") || c.includes("segment") || c.includes("gender") || c.includes("status"))
        ) || "";
        setBreakdown(breakdownDefault);

        if (!hasNums) {
          setAggregation("count");
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to load data rows.");
    } finally {
      setLoading(false);
    }
  };

  // Fetch AI Dashboard recommendations from backend
  const fetchDashboardLayout = async () => {
    if (dashboardLayout.length > 0) return;
    setDashLoading(true);
    try {
      const response = await fetch("http://localhost:8000/api/dashboard/layout");
      if (!response.ok) throw new Error("Failed to load AI Dashboard layout.");
      const resData = await response.json();
      setDashboardLayout(resData.layout || []);
    } catch (err: any) {
      console.error("Dashboard layout error:", err);
    } finally {
      setDashLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (viewMode === "dashboard" && rawData.length > 0) {
      fetchDashboardLayout();
    }
  }, [viewMode, rawData]);

  // Format Helper for Y axis tick tags
  const formatYAxis = (tickItem: any) => {
    if (tickItem === null || tickItem === undefined) return "";
    const valNum = Number(tickItem);
    if (isNaN(valNum)) return String(tickItem);
    if (valNum >= 1000000) return (valNum / 1000000).toFixed(1) + "M";
    if (valNum >= 1000) return (valNum / 1000).toFixed(1) + "k";
    return valNum.toFixed(0);
  };

  // Client-side grouping & aggregate calculator
  const getAggregatedData = (
    xCol: string, 
    yCol: string, 
    breakdownCol: string, 
    aggFunc: "sum" | "average" | "count"
  ): { chartData: any[]; seriesKeys: string[] } => {
    if (!rawData || rawData.length === 0 || !xCol || !yCol) return { chartData: [], seriesKeys: [] };

    const groupedMap = new Map<string, Record<string, { sum: number; count: number }>>();
    const allGroups = new Set<string>();

    rawData.forEach((row) => {
      const xVal = String(row[xCol] ?? "Unknown");
      const groupVal = breakdownCol ? String(row[breakdownCol] ?? "All") : "Value";
      
      let yVal = 0;
      if (aggFunc === "count") {
        yVal = 1;
      } else {
        const parsed = parseFloat(row[yCol]);
        yVal = isNaN(parsed) ? 0 : parsed;
      }

      allGroups.add(groupVal);

      if (!groupedMap.has(xVal)) {
        groupedMap.set(xVal, {});
      }
      
      const xGroup = groupedMap.get(xVal)!;
      if (!xGroup[groupVal]) {
        xGroup[groupVal] = { sum: 0, count: 0 };
      }
      xGroup[groupVal].sum += yVal;
      xGroup[groupVal].count += 1;
    });

    const chartData = Array.from(groupedMap.entries()).map(([xVal, groupData]) => {
      const rowItem: any = { name: xVal };
      Object.entries(groupData).forEach(([gVal, stats]) => {
        if (aggFunc === "sum") {
          rowItem[gVal] = parseFloat(stats.sum.toFixed(2));
        } else if (aggFunc === "average") {
          rowItem[gVal] = parseFloat((stats.sum / stats.count).toFixed(2));
        } else {
          rowItem[gVal] = stats.count;
        }
      });
      return rowItem;
    });

    chartData.sort((a, b) => {
      const dateA = Date.parse(a.name);
      const dateB = Date.parse(b.name);
      if (!isNaN(dateA) && !isNaN(dateB)) {
        return dateA - dateB;
      }
      const numA = parseFloat(a.name);
      const numB = parseFloat(b.name);
      if (!isNaN(numA) && !isNaN(numB)) {
        return numA - numB;
      }
      return a.name.localeCompare(b.name);
    });

    return {
      chartData,
      seriesKeys: Array.from(allGroups)
    };
  };

  // Compute total KPI aggregation sum/mean/count
  const computeTotalKPI = (chartDataArr: any[], keys: string[]) => {
    let sum = 0;
    chartDataArr.forEach((row) => {
      keys.forEach((k) => {
        sum += row[k] || 0;
      });
    });
    return sum;
  };

  // Export PDF & PNG Visual Report
  const exportChart = async (elementId: string, filename: string, type: "png" | "pdf") => {
    const element = document.getElementById(elementId);
    if (!element) return;
    
    const exportBtn = element.querySelector(".canvas-export-btn") as HTMLElement;
    if (exportBtn) exportBtn.style.display = "none";

    try {
      const imgData = await toPng(element, { quality: 1.0, backgroundColor: "#ffffff", pixelRatio: 2 });
      if (type === "png") {
        const link = document.createElement("a");
        link.download = `${filename}.png`;
        link.href = imgData;
        link.click();
      } else {
        const pdf = new jsPDF("l", "mm", "a4");
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (element.offsetHeight * pdfWidth) / element.offsetWidth;
        pdf.addImage(imgData, "PNG", 0, 10, pdfWidth, pdfHeight);
        pdf.save(`${filename}.pdf`);
      }
    } catch (err) {
      console.error("Export failure:", err);
    } finally {
      if (exportBtn) exportBtn.style.display = "flex";
    }
  };

  const { chartData, seriesKeys } = getAggregatedData(xAxis, yAxis, breakdown, aggregation);

  // Styling properties
  const gridColor = isLightMode ? "#e2e8f0" : "#1e293b";
  const axisLabelColor = isLightMode ? "#475569" : "#94a3b8";
  const tooltipStyle = isLightMode 
    ? { backgroundColor: "#fff", borderColor: "#e2e8f0", color: "#0f172a" } 
    : { backgroundColor: "#0d1222", borderColor: "#1e293b", color: "#fff" };

  // Render chart handler for any chart definition
  const renderSelectedChart = (
    type: string, 
    data: any[], 
    keys: string[], 
    xKey: string, 
    yKey: string, 
    breakdownKey: string
  ) => {
    if (data.length === 0) return null;
    
    // Cap breakdown series keys to prevent legend/series overflow (Max 8 keys)
    const cappedKeys = keys.slice(0, 8);

    // Apply Top-12 slicing for categorical charts when data exceeds 15 entries
    let chartDataToRender = data;
    const isCategorical = ["bar", "pie", "composed", "treemap", "radar"].includes(type);
    if (isCategorical && data.length > 15) {
      // Sort descending by aggregate value of capped keys
      const sortedData = [...data].sort((a, b) => {
        const sumA = cappedKeys.reduce((acc, k) => acc + (Number(a[k]) || 0), 0);
        const sumB = cappedKeys.reduce((acc, k) => acc + (Number(b[k]) || 0), 0);
        return sumB - sumA;
      });
      chartDataToRender = sortedData.slice(0, 12);
    }

    switch (type) {
      case "bar":
        return (
          <RechartsBarChart data={chartDataToRender} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
            <XAxis 
              dataKey="name" 
              tick={{ fontSize: 10, fill: axisLabelColor }} 
              axisLine={false} 
              tickLine={false} 
              interval="preserveStartEnd" 
              minTickGap={25}
              angle={-20}
              dx={-10}
              dy={10}
              textAnchor="end"
              height={55}
            />
            <YAxis tick={{ fontSize: 10, fill: axisLabelColor }} tickFormatter={formatYAxis} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
            {cappedKeys.map((key, index) => (
              <Bar key={key} dataKey={key} fill={COLORS[index % COLORS.length]} radius={[4, 4, 0, 0]} maxBarSize={45} stackId={breakdownKey ? "a" : undefined} />
            ))}
          </RechartsBarChart>
        );
      case "line":
        return (
          <RechartsLineChart data={chartDataToRender} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
            <XAxis 
              dataKey="name" 
              tick={{ fontSize: 10, fill: axisLabelColor }} 
              axisLine={false} 
              tickLine={false} 
              interval="preserveStartEnd" 
              minTickGap={25}
              angle={-20}
              dx={-10}
              dy={10}
              textAnchor="end"
              height={55}
            />
            <YAxis tick={{ fontSize: 10, fill: axisLabelColor }} tickFormatter={formatYAxis} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
            {cappedKeys.map((key, index) => (
              <Line key={key} type="monotone" dataKey={key} stroke={COLORS[index % COLORS.length]} strokeWidth={3} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            ))}
          </RechartsLineChart>
        );
      case "area":
        return (
          <RechartsAreaChart data={chartDataToRender} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
            <XAxis 
              dataKey="name" 
              tick={{ fontSize: 10, fill: axisLabelColor }} 
              axisLine={false} 
              tickLine={false} 
              interval="preserveStartEnd" 
              minTickGap={25}
              angle={-20}
              dx={-10}
              dy={10}
              textAnchor="end"
              height={55}
            />
            <YAxis tick={{ fontSize: 10, fill: axisLabelColor }} tickFormatter={formatYAxis} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
            {cappedKeys.map((key, index) => (
              <Area key={key} type="monotone" dataKey={key} stroke={COLORS[index % COLORS.length]} fill={COLORS[index % COLORS.length]} fillOpacity={0.15} strokeWidth={3} />
            ))}
          </RechartsAreaChart>
        );
      case "scatter":
        const scatterData = chartDataToRender.map(item => {
          const parsedX = parseFloat(item.name);
          return {
            ...item,
            xValue: isNaN(parsedX) ? 0 : parsedX
          };
        }).sort((a, b) => a.xValue - b.xValue);

        return (
          <RechartsScatterChart margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
            <XAxis 
              type="number" 
              dataKey="xValue" 
              name={xKey} 
              tick={{ fontSize: 10, fill: axisLabelColor }} 
              tickFormatter={formatYAxis}
              axisLine={false} 
              tickLine={false} 
            />
            <YAxis type="number" dataKey={cappedKeys[0]} name={yKey} tick={{ fontSize: 10, fill: axisLabelColor }} tickFormatter={formatYAxis} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ strokeDasharray: "3 3" }} />
            <Legend />
            {cappedKeys.map((key, index) => (
              <Scatter key={key} name={key} dataKey={key} data={scatterData} fill={COLORS[index % COLORS.length]} />
            ))}
          </RechartsScatterChart>
        );
      case "pie":
        return (
          <RechartsPieChart>
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
            <Pie
              data={chartDataToRender.map(item => ({
                name: item.name,
                value: cappedKeys.reduce((sum: number, k: string) => sum + (typeof item[k] === "number" ? item[k] : 0), 0)
              }))}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius={100}
              innerRadius={60}
              fill="#6366f1"
              label
            >
              {chartDataToRender.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
              ))}
            </Pie>
          </RechartsPieChart>
        );
      case "radar":
        return (
          <RechartsRadarChart cx="50%" cy="50%" outerRadius="70%" data={chartDataToRender}>
            <PolarGrid stroke={gridColor} />
            <PolarAngleAxis dataKey="name" tick={{ fontSize: 9, fill: axisLabelColor }} />
            <PolarRadiusAxis angle={30} tick={{ fontSize: 8, fill: axisLabelColor }} />
            {cappedKeys.map((key, index) => (
              <Radar key={key} name={key} dataKey={key} stroke={COLORS[index % COLORS.length]} fill={COLORS[index % COLORS.length]} fillOpacity={0.25} />
            ))}
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
          </RechartsRadarChart>
        );
      case "composed":
        return (
          <RechartsComposedChart data={chartDataToRender} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
            <XAxis 
              dataKey="name" 
              tick={{ fontSize: 10, fill: axisLabelColor }} 
              axisLine={false} 
              tickLine={false} 
              interval="preserveStartEnd" 
              minTickGap={25}
              angle={-20}
              dx={-10}
              dy={10}
              textAnchor="end"
              height={55}
            />
            <YAxis tick={{ fontSize: 10, fill: axisLabelColor }} tickFormatter={formatYAxis} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} />
            <Legend />
            {cappedKeys.map((key, index) => {
              const color = COLORS[index % COLORS.length];
              if (index === 0) {
                return <Bar key={key} dataKey={key} fill={color} radius={[4, 4, 0, 0]} maxBarSize={45} />;
              } else {
                return <Line key={key} type="monotone" dataKey={key} stroke={color} strokeWidth={3} dot={{ r: 3 }} />;
              }
            })}
          </RechartsComposedChart>
        );
      case "treemap":
        return (
          <RechartsTreemap
            data={chartDataToRender.map(item => ({
              name: item.name,
              size: cappedKeys.reduce((sum: number, k: string) => sum + (typeof item[k] === "number" ? item[k] : 0), 0)
            }))}
            dataKey="size"
            aspectRatio={4 / 3}
            stroke="#fff"
            fill="#6366f1"
          >
            <Tooltip contentStyle={tooltipStyle} />
          </RechartsTreemap>
        );
      default:
        return null;
    }
  };

  return (
    <div className={`p-8 sm:p-10 min-h-[600px] w-full transition-colors duration-500 ${isLightMode ? "text-slate-700" : "text-slate-100"}`}>
      
      {/* 1. SWITCHER TABS & GENERAL HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 mb-8 border-b pb-6 dark:border-gray-800 border-slate-200/80">
        <div>
          <h2 className={`text-2xl font-bold flex items-center gap-2 ${isLightMode ? "text-slate-900" : "text-white"}`}>
            <BarChart3 className="w-6 h-6 text-indigo-500" /> Visual Analytics Hub
          </h2>
          <p className={`text-xs mt-1 ${isLightMode ? "text-slate-500" : "text-slate-400"}`}>
            Configure ad-hoc columns or launch the dynamic AI Dashboard modeled after Tableau / Power BI consoles.
          </p>
        </div>

        {/* View mode switcher */}
        <div className="flex items-center gap-1.5 p-1 rounded-full border bg-slate-500/5 dark:border-gray-800 border-slate-200">
          <button 
            onClick={() => setViewMode("builder")}
            className={`px-5 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
              viewMode === "builder"
                ? "bg-indigo-600 text-white shadow-md"
                : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <Settings className="w-3.5 h-3.5" /> Ad-Hoc Visualizer
          </button>
          <button 
            onClick={() => setViewMode("dashboard")}
            className={`px-5 py-2 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 ${
              viewMode === "dashboard"
                ? "bg-indigo-600 text-white shadow-md"
                : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> AI Power BI Dashboard
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-300 rounded-2xl text-sm font-semibold">
          {error}
        </div>
      )}

      {loading && (
        <div className="flex flex-col items-center justify-center py-28 text-center">
          <Activity className="w-12 h-12 text-indigo-500 animate-spin mb-4" />
          <p className="font-bold text-sm">Aggregating database fields...</p>
        </div>
      )}

      {rawData.length > 0 && !loading && (
        <>
          {/* VIEW MODE A: AD-HOC CHART BUILDER */}
          {viewMode === "builder" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start animate-fade-in">
              
              {/* Configuration panel */}
              <Card className={`rounded-[24px] border shadow-lg ${isLightMode ? "bg-white border-slate-200" : "glass-panel border-gray-800"}`}>
                <CardContent className="p-6 space-y-6">
                  
                  <div className="flex items-center gap-2 border-b pb-3 mb-1 border-dashed border-slate-200 dark:border-gray-800">
                    <Settings className="w-4 h-4 text-indigo-500" />
                    <h3 className={`text-sm font-extrabold uppercase tracking-wider ${isLightMode ? "text-slate-800" : "text-slate-200"}`}>
                      Visualizer Controls
                    </h3>
                  </div>

                  {/* Chart type grid */}
                  <div className="space-y-2.5">
                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                      Select Chart Type
                    </label>
                    <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-500/5 border border-slate-500/10">
                      {[
                        { type: "bar", icon: BarChart3, label: "Bar" },
                        { type: "line", icon: LineChartIcon, label: "Line" },
                        { type: "area", icon: AreaChartIcon, label: "Area" },
                        { type: "scatter", icon: Activity, label: "Scat" },
                        { type: "pie", icon: PieChartIcon, label: "Pie" },
                        { type: "radar", icon: Sparkles, label: "Radr" },
                        { type: "composed", icon: Layers, label: "Comp" },
                        { type: "treemap", icon: Grid3X3, label: "Tree" }
                      ].map((item) => {
                        const Icon = item.icon;
                        const isActive = chartType === item.type;
                        return (
                          <button
                            key={item.type}
                            onClick={() => setChartType(item.type as any)}
                            title={item.label}
                            className={`py-2 px-1 rounded-lg flex flex-col items-center justify-center transition-all ${
                              isActive
                                ? "bg-indigo-600 text-white shadow"
                                : isLightMode
                                  ? "text-slate-400 hover:text-slate-800 hover:bg-slate-50"
                                  : "text-slate-500 hover:text-slate-200 hover:bg-gray-800/40"
                            }`}
                          >
                            <Icon className="w-4 h-4 mb-0.5" />
                            <span className="text-[8px] font-bold uppercase tracking-wider">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Dimension selector */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                      X-Axis Category (Dimension)
                    </label>
                    <select
                      value={xAxis}
                      onChange={(e) => setXAxis(e.target.value)}
                      className={`w-full text-xs font-bold py-2.5 px-3.5 rounded-xl border transition-all cursor-pointer outline-none appearance-none ${
                        isLightMode
                          ? "bg-white border-slate-200 text-slate-700 hover:border-indigo-400 shadow-sm"
                          : "bg-[#141b2d] border-gray-800 text-white hover:border-indigo-500/50"
                      }`}
                    >
                      {columns.map((col) => (
                        <option key={col} value={col}>{col.toUpperCase().replace(/_/g, " ")}</option>
                      ))}
                    </select>
                  </div>

                  {/* Metric selector */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                      Y-Axis Metric (Value)
                    </label>
                    <select
                      value={yAxis}
                      onChange={(e) => setYAxis(e.target.value)}
                      className={`w-full text-xs font-bold py-2.5 px-3.5 rounded-xl border transition-all cursor-pointer outline-none appearance-none ${
                        isLightMode
                          ? "bg-white border-slate-200 text-slate-700 hover:border-indigo-400 shadow-sm"
                          : "bg-[#141b2d] border-gray-800 text-white hover:border-indigo-500/50"
                      }`}
                    >
                      {columns.map((col) => (
                        <option key={col} value={col}>{col.toUpperCase().replace(/_/g, " ")}</option>
                      ))}
                    </select>
                  </div>

                  {/* Group breakdown */}
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <label className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                        Breakdown Group (Optional)
                      </label>
                      {breakdown && (
                        <button onClick={() => setBreakdown("")} className="text-[9px] font-bold text-indigo-500 hover:underline">
                          Clear
                        </button>
                      )}
                    </div>
                    <select
                      value={breakdown}
                      onChange={(e) => setBreakdown(e.target.value)}
                      className={`w-full text-xs font-bold py-2.5 px-3.5 rounded-xl border transition-all cursor-pointer outline-none appearance-none ${
                        isLightMode
                          ? "bg-white border-slate-200 text-slate-700 hover:border-indigo-400 shadow-sm"
                          : "bg-[#141b2d] border-gray-800 text-white hover:border-indigo-500/50"
                      }`}
                    >
                      <option value="">-- No Breakdown Segment --</option>
                      {columns
                        .filter((c) => c !== xAxis && c !== yAxis)
                        .map((col) => (
                          <option key={col} value={col}>{col.toUpperCase().replace(/_/g, " ")}</option>
                        ))}
                    </select>
                  </div>

                  {/* Aggregator */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                      Aggregation Function
                    </label>
                    <select
                      value={aggregation}
                      onChange={(e) => setAggregation(e.target.value as any)}
                      className={`w-full text-xs font-bold py-2.5 px-3.5 rounded-xl border transition-all cursor-pointer outline-none appearance-none ${
                        isLightMode
                          ? "bg-white border-slate-200 text-slate-700 hover:border-indigo-400 shadow-sm"
                          : "bg-[#141b2d] border-gray-800 text-white hover:border-indigo-500/50"
                      }`}
                    >
                      {hasNumericCols && <option value="sum">SUM</option>}
                      {hasNumericCols && <option value="average">AVERAGE (MEAN)</option>}
                      <option value="count">COUNT OF ENTRIES</option>
                    </select>
                  </div>

                </CardContent>
              </Card>

              {/* Chart canvas preview */}
              <div className="lg:col-span-2 space-y-6">
                <Card id="adhoc-canvas-card" className={`rounded-[32px] border overflow-hidden relative group shadow-xl ${
                  isLightMode ? "bg-white border-slate-200" : "glass-panel border-gray-800"
                }`}>
                  <CardContent className="p-6 sm:p-8 space-y-6">
                    
                    <div className="flex justify-between items-center border-b pb-4 border-dashed border-slate-200 dark:border-gray-800">
                      <div>
                        <span className="text-[10px] font-black uppercase tracking-widest text-indigo-500 bg-indigo-500/10 px-2.5 py-1 rounded-full border border-indigo-500/25">
                          Visualizer Canvas
                        </span>
                        <h3 className={`text-lg font-black mt-2 transition-colors duration-300 ${isLightMode ? "text-slate-800" : "text-white"}`}>
                          {xAxis.toUpperCase().replace(/_/g, " ")} by {yAxis.toUpperCase().replace(/_/g, " ")}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 canvas-export-btn">
                        <Button
                          onClick={() => exportChart("adhoc-canvas-card", `Asyst_Chart_${xAxis}_by_${yAxis}`, "png")}
                          size="sm"
                          variant="outline"
                          className={`h-9 rounded-full ${isLightMode ? "bg-white border-slate-200 text-slate-700 hover:bg-slate-50" : "border-gray-800 bg-transparent text-slate-300 hover:text-white"}`}
                        >
                          <Download className="w-3.5 h-3.5 mr-2" /> PNG
                        </Button>
                        <Button
                          onClick={() => exportChart("adhoc-canvas-card", `Asyst_Report_${xAxis}_by_${yAxis}`, "pdf")}
                          size="sm"
                          className="h-9 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                        >
                          PDF Report
                        </Button>
                      </div>
                    </div>

                    {/* KPI readout */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className={`p-4 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                        isLightMode ? "bg-slate-50 border-slate-200 text-slate-600" : "bg-[#141b2d]/40 border-gray-800 text-slate-400"
                      }`}>
                        <span className="flex items-center gap-1.5"><Layers className="w-4 h-4 text-indigo-400" /> Grouped by: <strong className="uppercase text-indigo-500">{xAxis}</strong></span>
                        <span>Function: <strong className="uppercase text-emerald-500">{aggregation}</strong></span>
                      </div>
                      
                      <div className={`p-4 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                        isLightMode ? "bg-indigo-50/50 border-indigo-100 text-indigo-900" : "bg-indigo-500/10 border-indigo-500/20 text-indigo-300"
                      }`}>
                        <span>Aggregated Total:</span>
                        <strong className="text-sm font-black">{computeTotalKPI(chartData, seriesKeys).toLocaleString()}</strong>
                      </div>
                    </div>

                    {/* Chart Frame */}
                    <div className="w-full min-w-0 h-[380px]">
                      <ResponsiveContainer width="100%" height={380} minWidth={0}>
                        {renderSelectedChart(chartType, chartData, seriesKeys, xAxis, yAxis, breakdown)}
                      </ResponsiveContainer>
                    </div>

                  </CardContent>
                </Card>

                {/* Collapsible details table */}
                <div className="w-full">
                  <Button 
                    onClick={() => setShowTable(!showTable)}
                    variant="outline"
                    className={`w-full py-6 rounded-2xl border flex items-center justify-between text-xs font-bold ${
                      isLightMode ? "bg-white border-slate-200 text-slate-700 hover:bg-slate-50" : "border-gray-800 text-slate-300 hover:text-white"
                    }`}
                  >
                    <span className="flex items-center gap-2"><Table className="w-4 h-4 text-indigo-500" /> {showTable ? "Hide Aggregated Data Matrix" : "Show Aggregated Data Matrix"}</span>
                    <span className="text-[10px] uppercase font-bold text-slate-400">{chartData.length} rows calculated</span>
                  </Button>

                  {showTable && chartData.length > 0 && (
                    <div className={`mt-3 overflow-hidden border rounded-[20px] shadow-lg animate-fade-in ${
                      isLightMode ? "bg-white border-slate-200" : "glass-panel border-gray-800"
                    }`}>
                      <div className="overflow-x-auto max-h-[300px]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className={`border-b font-extrabold uppercase tracking-wider ${
                              isLightMode ? "bg-slate-50 border-slate-200 text-slate-500" : "bg-[#141b2d]/70 border-gray-800 text-slate-400"
                            }`}>
                              <th className="py-3.5 px-6">{xAxis.replace(/_/g, " ")}</th>
                              {seriesKeys.map((key: string) => (
                                <th key={key} className="py-3.5 px-6 text-right">{key.replace(/_/g, " ")} ({aggregation.toUpperCase()})</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className={`divide-y ${isLightMode ? "divide-slate-100" : "divide-gray-800"}`}>
                            {chartData.map((row: any, idx: number) => (
                              <tr key={idx} className={`transition-colors border-b ${
                                isLightMode ? "hover:bg-slate-50/50 border-slate-100 text-slate-700" : "hover:bg-[#141b2d]/30 border-gray-800/60 text-slate-300"
                              }`}>
                                <td className="py-3 px-6 font-bold">{row.name}</td>
                                {seriesKeys.map((key: string) => (
                                  <td key={key} className="py-3 px-6 text-right font-mono font-semibold">
                                    {row[key] !== undefined ? row[key].toLocaleString() : "0"}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

              </div>

            </div>
          )}

          {/* VIEW MODE B: AI POWER BI / TABLEAU DASHBOARD */}
          {viewMode === "dashboard" && (
            <div className="space-y-8 animate-fade-in">
              
              {/* Power BI summary telemetry bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                {[
                  { label: "Scanned Records", value: rawData.length.toLocaleString(), icon: Activity, color: "text-indigo-500 bg-indigo-500/10" },
                  { label: "AI Dashboard Panels", value: "4 Grid Tiles", icon: LayoutGrid, color: "text-emerald-500 bg-emerald-500/10" },
                  { label: "Active Calculations", value: `${columns.length} Fields`, icon: RefreshCw, color: "text-amber-500 bg-amber-500/10" }
                ].map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <Card key={idx} className={`rounded-2xl border shadow-md ${isLightMode ? "bg-white border-slate-200/80 shadow-slate-100" : "glass-panel border-gray-850"}`}>
                      <CardContent className="p-5 flex items-center justify-between">
                        <div>
                          <p className={`text-[10px] font-bold uppercase tracking-wider ${isLightMode ? "text-slate-400" : "text-slate-500"}`}>{item.label}</p>
                          <h4 className="text-xl font-black mt-1">{item.value}</h4>
                        </div>
                        <div className={`p-3 rounded-xl ${item.color}`}>
                          <Icon className="w-5 h-5" />
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              {dashLoading && (
                <div className="flex flex-col items-center justify-center py-28 text-center">
                  <Activity className="w-12 h-12 text-indigo-500 animate-spin mb-4" />
                  <p className="font-bold text-sm">LLM is evaluating fields and building layout...</p>
                </div>
              )}

              {/* 2x2 Dashboard grid */}
              {dashboardLayout.length > 0 && !dashLoading && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {dashboardLayout.map((tile, idx) => {
                    const tileDetails = getAggregatedData(tile.x_axis, tile.y_axis, tile.breakdown, tile.aggregation);
                    const kpiTotal = computeTotalKPI(tileDetails.chartData, tileDetails.seriesKeys);
                    const tileId = `dashboard-tile-${idx}`;

                    return (
                      <Card id={tileId} key={idx} className={`rounded-[28px] border overflow-hidden shadow-lg flex flex-col justify-between ${
                        isLightMode ? "bg-white border-slate-200" : "glass-panel border-gray-800"
                      }`}>
                        <CardContent className="p-6 space-y-5 flex-1 flex flex-col justify-between">
                          
                          {/* Tile header */}
                          <div className="flex justify-between items-start border-b pb-3 border-dashed border-slate-200 dark:border-gray-800">
                            <div className="flex-1 min-w-0 pr-4">
                              <span className="text-[9px] font-extrabold uppercase tracking-widest text-indigo-500 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                                {tile.chart_type.toUpperCase()}
                              </span>
                              <h4 className={`text-md font-extrabold mt-1 leading-snug break-words ${isLightMode ? "text-slate-800" : "text-white"}`}>
                                {tile.title}
                              </h4>
                            </div>
                            
                            {/* Export / data toggle menu */}
                            <div className="flex items-center gap-1.5 flex-shrink-0 canvas-export-btn">
                              <button 
                                onClick={() => setExpandedTileTable(expandedTileTable === idx ? null : idx)}
                                title="Show data matrix"
                                className={`p-1.5 rounded-lg border ${
                                  isLightMode 
                                    ? "border-slate-200 hover:bg-slate-50 text-slate-500" 
                                    : "border-gray-800 hover:bg-slate-800 text-slate-400"
                                }`}
                              >
                                <Table className="w-3.5 h-3.5" />
                              </button>
                              <button 
                                onClick={() => exportChart(tileId, `Asyst_Dashboard_Tile_${idx}`, "png")}
                                title="Download PNG"
                                className={`p-1.5 rounded-lg border ${
                                  isLightMode 
                                    ? "border-slate-200 hover:bg-slate-50 text-slate-500" 
                                    : "border-gray-800 hover:bg-slate-800 text-slate-400"
                                }`}
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Dynamic tile summary KPI indicators */}
                          <div className="grid grid-cols-2 gap-3 text-[10px] font-bold">
                            <div className={`p-2.5 rounded-lg border ${
                              isLightMode ? "bg-slate-50 border-slate-200 text-slate-600" : "bg-[#141b2d]/30 border-gray-800 text-slate-400"
                            }`}>
                              <p className="text-[9px] uppercase tracking-wide text-slate-400">Dimension</p>
                              <p className="uppercase mt-0.5 truncate text-indigo-500">{tile.x_axis}</p>
                            </div>
                            <div className={`p-2.5 rounded-lg border ${
                              isLightMode ? "bg-indigo-50/40 border-indigo-100 text-indigo-900" : "bg-indigo-500/10 border-indigo-500/20 text-indigo-300"
                            }`}>
                              <p className="text-[9px] uppercase tracking-wide text-slate-400">Total {tile.aggregation}</p>
                              <p className="mt-0.5 truncate text-emerald-500">{kpiTotal.toLocaleString()}</p>
                            </div>
                          </div>

                          {/* Chart render frame */}
                          <div className="w-full min-w-0 h-[280px] pt-2">
                            <ResponsiveContainer width="100%" height={280} minWidth={0}>
                              {renderSelectedChart(
                                tile.chart_type, 
                                tileDetails.chartData, 
                                tileDetails.seriesKeys, 
                                tile.x_axis, 
                                tile.y_axis, 
                                tile.breakdown
                              )}
                            </ResponsiveContainer>
                          </div>

                          {/* Collapsible raw data drawer */}
                          {expandedTileTable === idx && tileDetails.chartData.length > 0 && (
                            <div className={`mt-2 overflow-hidden border rounded-xl animate-fade-in ${
                              isLightMode ? "bg-white border-slate-200" : "bg-slate-900 border-gray-800"
                            }`}>
                              <div className="overflow-x-auto max-h-[140px] text-[10px]">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className={`border-b font-extrabold uppercase ${
                                      isLightMode ? "bg-slate-100 border-slate-200 text-slate-500" : "bg-[#141b2d]/70 border-gray-800 text-slate-400"
                                    }`}>
                                      <th className="py-2 px-4">{tile.x_axis}</th>
                                      {tileDetails.seriesKeys.map(key => (
                                        <th key={key} className="py-2 px-4 text-right">{key} ({tile.aggregation})</th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {tileDetails.chartData.map((row, rIdx) => (
                                      <tr key={rIdx} className={`border-b ${isLightMode ? "hover:bg-slate-50 text-slate-600" : "hover:bg-slate-800 text-slate-300"}`}>
                                        <td className="py-1.5 px-4 font-bold">{row.name}</td>
                                        {tileDetails.seriesKeys.map(key => (
                                          <td key={key} className="py-1.5 px-4 text-right font-mono font-semibold">
                                            {row[key] !== undefined ? row[key].toLocaleString() : "0"}
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}

                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}

            </div>
          )}
        </>
      )}

    </div>
  );
}
