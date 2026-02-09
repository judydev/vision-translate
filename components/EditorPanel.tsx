import React, { useState, useEffect } from 'react';
import { TranslatedItem } from '../types';
import { Trash2, Move, Type, Plus, Play, Pause, Clock, ArrowRight } from 'lucide-react';

interface EditorPanelProps {
  currentTimestamp: number;
  duration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  items: TranslatedItem[];
  selectedItemId: string | null;
  onSelectItem: (id: string | null) => void;
  onUpdateItem: (id: string, updates: Partial<TranslatedItem>) => void;
  onDeleteItem: (id: string) => void;
  onAddItem: () => void;
  onClose: () => void;
  activeFrameTimestamp?: number;
  activeFrameEndTime?: number;
  onFrameStartChange?: (newTime: number) => void;
  onFrameEndChange?: (newTime: number) => void;
}

// Helpers duplicated from ControlPanel (or could be moved to utils)
const formatTime = (seconds: number) => {
  if (!isFinite(seconds) || isNaN(seconds)) return "00:00.0";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 10);
  return `${m}:${s.toString().padStart(2, '0')}.${ms}`;
};

const parseTimeStrict = (timeStr: string): number | null => {
  // Support MM:SS.ms or just seconds
  if (timeStr.includes(':')) {
    const parts = timeStr.split(':');
    const m = parseFloat(parts[0]);
    const s = parseFloat(parts[1]);
    if (isNaN(m) || isNaN(s)) return null;
    return m * 60 + s;
  } else {
    const s = parseFloat(timeStr);
    return isNaN(s) ? null : s;
  }
};


const EditorPanel: React.FC<EditorPanelProps> = ({
  currentTimestamp,
  duration,
  isPlaying,
  onTogglePlay,
  onSeek,
  items,
  selectedItemId,
  onSelectItem,
  onUpdateItem,
  onDeleteItem,
  onAddItem,
  onClose,
  activeFrameTimestamp,
  activeFrameEndTime,
  onFrameStartChange,
  onFrameEndChange
}) => {
  const selectedItem = items.find(i => i.id === selectedItemId);

  // Local state for time inputs
  const [startTimeStr, setStartTimeStr] = useState("");
  const [endTimeStr, setEndTimeStr] = useState("");

  useEffect(() => {
    if (activeFrameTimestamp !== undefined) {
        setStartTimeStr(formatTime(activeFrameTimestamp));
    }
    if (activeFrameEndTime !== undefined) {
        setEndTimeStr(formatTime(activeFrameEndTime));
    }
  }, [activeFrameTimestamp, activeFrameEndTime]);

  const handleStartSubmit = () => {
    const t = parseTimeStrict(startTimeStr);
    if (t !== null && onFrameStartChange) {
        onFrameStartChange(t);
    } else {
        // Reset on invalid
        if (activeFrameTimestamp !== undefined) setStartTimeStr(formatTime(activeFrameTimestamp));
    }
  };

  const handleEndSubmit = () => {
    const t = parseTimeStrict(endTimeStr);
    if (t !== null && onFrameEndChange) {
        onFrameEndChange(t);
    } else {
        if (activeFrameEndTime !== undefined) setEndTimeStr(formatTime(activeFrameEndTime));
    }
  };

  // Helper to update full box at once to avoid stale state race conditions
  const updateFullBox = (newBox: number[]) => {
    if (!selectedItem) return;
    // Clamp all values 0-1000
    const clampedBox = newBox.map(v => Math.max(0, Math.min(1000, v)));
    onUpdateItem(selectedItem.id, { box_2d: clampedBox });
  };

  return (
    <div className="bg-slate-900 border-l border-slate-800 h-[calc(100vh-4rem)] flex flex-col shadow-2xl">
      {/* Header */}
      <div className="p-4 border-b border-slate-800 bg-slate-950">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-white font-bold">Editor</h2>
          <button 
            onClick={onClose}
            className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1 rounded transition"
          >
            Exit
          </button>
        </div>

        {/* Playback Controls */}
        <div className="flex flex-col space-y-2">
           <div className="flex items-center space-x-3">
              <button 
                onClick={onTogglePlay}
                className="p-2 rounded-full bg-blue-600 hover:bg-blue-500 text-white transition-colors flex-shrink-0"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <div className="flex-1 flex flex-col justify-center">
                 <input 
                    type="range"
                    min="0"
                    max={duration > 0 ? duration : 100}
                    step="0.01"
                    value={currentTimestamp}
                    onChange={(e) => onSeek(parseFloat(e.target.value))}
                    className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
                 />
                 <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                    <span>{formatTime(currentTimestamp)}</span>
                    <span>{formatTime(duration)}</span>
                 </div>
              </div>
           </div>
        </div>

        {/* Frame Timing Controls */}
        {activeFrameTimestamp !== undefined && (
            <div className="mt-4 pt-3 border-t border-slate-800/50">
                <div className="flex items-center justify-between text-xs mb-1 text-slate-400">
                    <span className="flex items-center"><Clock className="w-3 h-3 mr-1"/> Frame Timing</span>
                </div>
                <div className="flex items-center space-x-2 bg-slate-900 p-1.5 rounded border border-slate-800">
                     <input 
                        type="text" 
                        className="bg-transparent text-center text-xs text-blue-300 w-16 focus:outline-none border-b border-transparent focus:border-blue-500"
                        value={startTimeStr}
                        onChange={(e) => setStartTimeStr(e.target.value)}
                        onBlur={handleStartSubmit}
                        onKeyDown={(e) => e.key === 'Enter' && handleStartSubmit()}
                        title="Start Time"
                     />
                     <ArrowRight className="w-3 h-3 text-slate-600" />
                     <input 
                        type="text" 
                        className="bg-transparent text-center text-xs text-slate-300 w-16 focus:outline-none border-b border-transparent focus:border-slate-500"
                        value={endTimeStr}
                        onChange={(e) => setEndTimeStr(e.target.value)}
                        onBlur={handleEndSubmit}
                        onKeyDown={(e) => e.key === 'Enter' && handleEndSubmit()}
                        title="End Time (Cutoff)"
                     />
                </div>
            </div>
        )}
      </div>

      {/* List of Items */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {items.length === 0 ? (
          <div className="text-center text-slate-500 py-10 flex flex-col items-center">
            <Type className="w-8 h-8 mb-2 opacity-50" />
            <p>No text detected at this second.</p>
          </div>
        ) : (
          items.map((item) => (
            <div 
              key={item.id}
              onClick={() => onSelectItem(item.id)}
              className={`p-3 rounded-lg border cursor-pointer transition-all ${
                selectedItemId === item.id 
                  ? 'bg-blue-900/20 border-blue-500 shadow-md' 
                  : 'bg-slate-800 border-slate-700 hover:border-slate-500'
              }`}
            >
              <div className="flex justify-between items-start mb-2">
                <div className="flex flex-col min-w-0 flex-1 mr-2">
                    <span className="text-xs font-mono text-slate-400 truncate">
                    {item.original_text || "(No Original Text)"}
                    </span>
                </div>
                {selectedItemId === item.id && (
                  <button 
                    onClick={(e) => { e.stopPropagation(); onDeleteItem(item.id); }}
                    className="text-red-400 hover:text-red-300 p-1 rounded hover:bg-red-900/30 flex-shrink-0"
                    title="Delete"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
              
              {selectedItemId === item.id ? (
                <textarea
                  value={item.translated_text}
                  onChange={(e) => onUpdateItem(item.id, { translated_text: e.target.value })}
                  className="w-full bg-slate-950 border border-blue-900/50 rounded p-2 text-sm text-white focus:outline-none focus:border-blue-500 resize-none h-20"
                  autoFocus
                />
              ) : (
                <p className="text-sm text-slate-200 line-clamp-2">{item.translated_text}</p>
              )}
            </div>
          ))
        )}

        <button
          onClick={onAddItem}
          className="w-full py-3 border-2 border-dashed border-slate-700 rounded-lg text-slate-500 hover:border-slate-500 hover:text-slate-300 hover:bg-slate-800/50 transition flex items-center justify-center text-sm font-medium"
        >
          <Plus className="w-4 h-4 mr-2" />
          Add Text Box
        </button>
      </div>

      {/* Box Controls (Only if selected) */}
      {selectedItem && (
        <div className="p-4 bg-slate-850 border-t border-slate-800 space-y-6">
          
          {/* Font Size */}
          <div>
            <div className="flex items-center space-x-2 text-slate-300 text-sm font-semibold mb-2">
              <Type className="w-4 h-4" />
              <span>Font Size (pt)</span>
              <span className="text-xs text-slate-500 font-normal ml-auto">{selectedItem.font_size || 24}pt</span>
            </div>
            <input 
                 type="range" min="8" max="120" step="1"
                 value={selectedItem.font_size || 24}
                 onChange={(e) => {
                    onUpdateItem(selectedItem.id, { font_size: parseInt(e.target.value) });
                 }}
                 className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center space-x-2 text-slate-300 text-sm font-semibold mb-2">
              <Move className="w-4 h-4" />
              <span>Position & Size</span>
            </div>
          
            <div className="grid grid-cols-2 gap-4">
              {/* Y Position (Top) */}
              <div>
                <label className="block text-xs text-slate-500 mb-1">Top (%)</label>
                <input 
                  type="range" min="0" max="100" step="0.1"
                  value={selectedItem.box_2d[0] / 10}
                  onChange={(e) => {
                      const newVal = parseFloat(e.target.value) * 10;
                      const height = selectedItem.box_2d[2] - selectedItem.box_2d[0];
                      updateFullBox([newVal, selectedItem.box_2d[1], newVal + height, selectedItem.box_2d[3]]);
                  }}
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* X Position (Left) */}
              <div>
                <label className="block text-xs text-slate-500 mb-1">Left (%)</label>
                <input 
                  type="range" min="0" max="100" step="0.1"
                  value={selectedItem.box_2d[1] / 10}
                  onChange={(e) => {
                      const newVal = parseFloat(e.target.value) * 10;
                      const width = selectedItem.box_2d[3] - selectedItem.box_2d[1];
                      updateFullBox([selectedItem.box_2d[0], newVal, selectedItem.box_2d[2], selectedItem.box_2d[1] + width]);
                  }}
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* Height */}
              <div>
                <label className="block text-xs text-slate-500 mb-1">Height (%)</label>
                <input 
                  type="range" min="1" max="100" step="0.1"
                  value={(selectedItem.box_2d[2] - selectedItem.box_2d[0]) / 10}
                  onChange={(e) => {
                      const h = parseFloat(e.target.value) * 10;
                      updateFullBox([selectedItem.box_2d[0], selectedItem.box_2d[1], selectedItem.box_2d[0] + h, selectedItem.box_2d[3]]);
                  }}
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* Width */}
              <div>
                <label className="block text-xs text-slate-500 mb-1">Width (%)</label>
                <input 
                  type="range" min="1" max="100" step="0.1"
                  value={(selectedItem.box_2d[3] - selectedItem.box_2d[1]) / 10}
                  onChange={(e) => {
                      const w = parseFloat(e.target.value) * 10;
                      updateFullBox([selectedItem.box_2d[0], selectedItem.box_2d[1], selectedItem.box_2d[2], selectedItem.box_2d[1] + w]);
                  }}
                  className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EditorPanel;