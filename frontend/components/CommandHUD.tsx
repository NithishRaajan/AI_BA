"use client";

import React, { useState, useEffect, useRef } from "react";
import { Search, Bot, Calculator, Compass, Columns, Sparkles, Terminal } from "lucide-react";

type CommandHUDProps = {
  isOpen: boolean;
  onClose: () => void;
  onExecute: (cmd: string, args: string) => void;
  columns?: string[];
};

export default function CommandHUD({ isOpen, onClose, onExecute, columns = [] }: CommandHUDProps) {
  const [input, setInput] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const modalRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input on open
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
      setInput("");
      setSelectedIndex(0);
    }
  }, [isOpen]);

  // Handle hotkeys and clicks outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isOpen, onClose]);

  // List of available suggestions
  const getSuggestions = () => {
    const cleanInput = input.toLowerCase();
    
    // Command triggers
    const commands = [
      { id: "chat", title: "/chat [question]", description: "Ask the BI Copilot a question", icon: Bot, category: "AI Tools" },
      { id: "stats", title: "/stats", description: "Launch OLS Statistical Studio", icon: Calculator, category: "Data Science" },
      { id: "profile", title: "/profile", description: "Open Data Health & Profile Panel", icon: Compass, category: "Diagnostics" },
      { id: "columns", title: "/columns", description: "List all column schema definitions", icon: Columns, category: "Schema" }
    ];

    if (!cleanInput) return commands;

    // Filter based on input
    const filteredCommands = commands.filter(cmd => 
      cmd.title.toLowerCase().includes(cleanInput) || 
      cmd.description.toLowerCase().includes(cleanInput)
    );

    // If input is not a slash command, suggest as a chat query
    if (!cleanInput.startsWith("/") && filteredCommands.length === 0) {
      return [{
        id: "chat-direct",
        title: `Ask AI: "${input}"`,
        description: "Submit directly to Asyst Chatbot",
        icon: Sparkles,
        category: "Instant Analysis"
      }];
    }

    // List columns if "/columns " is typed
    if (cleanInput.startsWith("/columns")) {
      const colFilter = cleanInput.replace("/columns", "").trim();
      const filteredCols = columns
        .filter(c => c.toLowerCase().includes(colFilter))
        .map(col => ({
          id: `column-${col}`,
          title: `Column: ${col}`,
          description: `Examine column details in diagnostics profile`,
          icon: Columns,
          category: "Columns List"
        }));
      return filteredCols.slice(0, 5);
    }

    return filteredCommands;
  };

  const suggestions = getSuggestions();

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (suggestions[selectedIndex]) {
        handleSelect(suggestions[selectedIndex]);
      }
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  const handleSelect = (sugg: any) => {
    if (sugg.id === "stats") {
      onExecute("stats", "");
    } else if (sugg.id === "profile") {
      onExecute("profile", "");
    } else if (sugg.id === "columns") {
      setInput("/columns ");
      return;
    } else if (sugg.id.startsWith("column-")) {
      const colName = sugg.id.replace("column-", "");
      onExecute("column-search", colName);
    } else if (sugg.id === "chat-direct") {
      onExecute("chat", input);
    } else if (sugg.id === "chat") {
      setInput("/chat ");
      return;
    } else if (sugg.id === "chat" && input.startsWith("/chat ")) {
      const chatQuery = input.replace("/chat ", "").trim();
      onExecute("chat", chatQuery);
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4 bg-black/60 backdrop-blur-sm animate-fade-in duration-200">
      
      {/* HUD Container */}
      <div 
        ref={modalRef} 
        className="w-full max-w-xl glass-panel rounded-3xl border border-gray-800 shadow-2xl overflow-hidden bg-[#0d1222]/95 backdrop-blur-xl animate-scale-up"
        onKeyDown={handleKeyDown}
      >
        {/* Input area */}
        <div className="flex items-center px-5 py-4 border-b border-gray-800/80 gap-3">
          <Search className="w-5 h-5 text-indigo-400" />
          <input 
            ref={inputRef}
            type="text" 
            placeholder="Type a command or ask a question (e.g. /chat, /stats)..." 
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setSelectedIndex(0);
            }}
            className="w-full bg-transparent border-none text-white focus:outline-none placeholder-slate-500 text-md"
          />
          <kbd className="hidden sm:inline-flex h-5 select-none items-center gap-1 rounded border border-gray-800 bg-[#141b2d] px-1.5 font-mono text-[10px] font-medium text-slate-400">
            <span>ESC</span>
          </kbd>
        </div>

        {/* Suggestions list */}
        <div className="max-h-[320px] overflow-y-auto p-2">
          {suggestions.length === 0 ? (
            <div className="py-8 text-center text-slate-400 text-sm">
              No matching commands or analytics workflows found.
            </div>
          ) : (
            <div className="space-y-1">
              {suggestions.map((sugg, idx) => {
                const IconComponent = sugg.icon;
                const isSelected = idx === selectedIndex;
                
                return (
                  <button
                    key={sugg.id}
                    onClick={() => handleSelect(sugg)}
                    className={`w-full flex items-center justify-between text-left p-3 rounded-2xl transition-all duration-150 border border-transparent ${
                      isSelected 
                        ? "bg-indigo-600 border-indigo-500 text-white" 
                        : "hover:bg-[#141b2d]/50 text-slate-300"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-xl flex items-center justify-center flex-shrink-0 ${
                        isSelected ? "bg-white/10" : "bg-indigo-500/10 border border-indigo-500/10"
                      }`}>
                        <IconComponent className={`w-4 h-4 ${isSelected ? "text-white" : "text-indigo-400"}`} />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold">{sugg.title}</h4>
                        <p className={`text-xs mt-0.5 ${isSelected ? "text-indigo-200" : "text-slate-500"}`}>{sugg.description}</p>
                      </div>
                    </div>
                    
                    <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded ${
                      isSelected ? "bg-white/20 text-white" : "bg-gray-800 text-slate-500 border border-gray-700/50"
                    }`}>
                      {sugg.category}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* HUD Footer */}
        <div className="px-5 py-3.5 bg-[#060913]/80 border-t border-gray-800/80 flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-1.5">
            <Terminal className="w-3.5 h-3.5 text-slate-600" />
            <span>Asyst command prompt v1.0</span>
          </div>
          <div className="flex items-center gap-3 font-mono">
            <span>↑↓ to navigate</span>
            <span>↵ to select</span>
          </div>
        </div>

      </div>
    </div>
  );
}
