import React, { useState, useEffect, useRef } from 'react';
import { TargetLanguage, AppState } from '../types';
import { Loader2, Upload, Scan, Download, Film, Clock, Video } from 'lucide-react';

interface ControlPanelProps {
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  targetLanguage: TargetLanguage;
  setTargetLanguage: (lang: TargetLanguage) => void;
  onAnalyze: () => void;
  onProcessFullVideo: () => void;
  appState: AppState;
  hasVideo: boolean;
  frameCount: number;
  onDownloadJSON: () => void;
  onExportVideo: (fps: number) => void;
  progress: number;
  videoDuration: number;
  startTime: number;
  setStartTime: (t: number) => void;
  endTime: number;
  setEndTime: (t: number) => void;
  onError: (msg: string) => void;
}

// Helper to format seconds to MM:SS
const formatTime = (seconds: number) => {
  if (!isFinite(seconds) || isNaN(seconds)) return "00:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

// Strict MM:SS regex
const TIME_FORMAT_REGEX = /^\d{1,3}:[0-5]\d$/;

// Helper to parse MM:SS to seconds. Returns null if invalid or partial.
const parseTimeStrict = (timeStr: string): number | null => {
  if (!TIME_FORMAT_REGEX.test(timeStr)) return null;
  const parts = timeStr.split(':');
  const m = parseInt(parts[0], 10);
  const s = parseInt(parts[1], 10);
  return m * 60 + s;
};

const ControlPanel: React.FC<ControlPanelProps> = ({
  onUpload,
  targetLanguage,
  setTargetLanguage,
  onAnalyze,
  onProcessFullVideo,
  appState,
  hasVideo,
  frameCount,
  onDownloadJSON,
  onExportVideo,
  progress,
  videoDuration,
  startTime,
  setStartTime,
  endTime,
  setEndTime,
  onError,
}) => {
  const isBusy = appState === AppState.ANALYZING || appState === AppState.PROCESSING || appState === AppState.EXPORTING;
  
  // Local state for inputs
  const [startStr, setStartStr] = useState("00:00");
  const [endStr, setEndStr] = useState("00:00");
  const [exportFps, setExportFps] = useState<number>(30);

  // Track if we are currently editing to avoid overwriting user input with prop syncs
  const isEditingStart = useRef(false);
  const isEditingEnd = useRef(false);

  // Sync local strings when props change (e.g. on video load), but only if not editing
  useEffect(() => {
    if (!isEditingStart.current) {
      setStartStr(formatTime(startTime));
    }
  }, [startTime]);

  useEffect(() => {
    if (!isEditingEnd.current) {
      setEndStr(formatTime(endTime));
    }
  }, [endTime]);

  const handleStartChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    isEditingStart.current = true;
    const val = e.target.value;
    setStartStr(val);
    
    // Only update parent state if valid, otherwise keep local state only
    const secs = parseTimeStrict(val);
    if (secs !== null) {
       setStartTime(secs);
    }
  };

  const handleStartBlur = () => {
    isEditingStart.current = false;
    // On blur, if invalid, maybe revert? Or leave it for the Process button to catch.
    const secs = parseTimeStrict(startStr);
    if (secs !== null) {
       setStartStr(formatTime(secs)); // Reformat nicely (e.g. 1:30 -> 01:30)
    }
  };

  const handleEndChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    isEditingEnd.current = true;
    const val = e.target.value;
    setEndStr(val);

    const secs = parseTimeStrict(val);
    if (secs !== null) {
       setEndTime(secs);
    }
  };

  const handleEndBlur = () => {
    isEditingEnd.current = false;
    const secs = parseTimeStrict(endStr);
    if (secs !== null) {
       setEndStr(formatTime(secs));
    }
  };

  const handleProcessClick = () => {
    // 1. Strict Format Check
    if (!TIME_FORMAT_REGEX.test(startStr)) {
        onError("Start time must be in MM:SS format (e.g., 00:15 or 01:30).");
        return;
    }
    if (!TIME_FORMAT_REGEX.test(endStr)) {
        onError("End time must be in MM:SS format (e.g., 00:15 or 01:30).");
        return;
    }

    // 2. Logic Check (Safety)
    const s = parseTimeStrict(startStr);
    const e = parseTimeStrict(endStr);

    if (s !== null && e !== null && s >= e) {
        onError("Start time must be before End time.");
        return;
    }

    onProcessFullVideo();
  };

  return (
    <div className="bg-slate-850 p-6 rounded-xl border border-slate-700 space-y-6 shadow-xl">
      <div>
        <h2 className="text-xl font-bold text-white mb-1">1. Upload Video</h2>
        <p className="text-slate-400 text-sm mb-3">Select an MP4 or WebM file.</p>
        <label className="flex items-center justify-center w-full h-12 px-4 transition bg-slate-800 border-2 border-slate-600 border-dashed rounded-lg appearance-none cursor-pointer hover:border-blue-500 hover:bg-slate-750 focus:outline-none">
          <div className="flex items-center space-x-2">
            <Upload className="w-5 h-5 text-slate-400" />
            <span className="font-medium text-slate-300">Choose File</span>
          </div>
          <input
            type="file"
            name="file_upload"
            className="hidden"
            accept="video/mp4,video/webm"
            onChange={onUpload}
            disabled={isBusy}
          />
        </label>
      </div>

      <div>
        <h2 className="text-xl font-bold text-white mb-1">2. Settings</h2>
        
        {/* Language */}
        <div className="mb-4">
            <p className="text-slate-400 text-xs font-medium uppercase tracking-wider mb-2">Target Language</p>
            <div className="relative">
            <select
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value as TargetLanguage)}
                className="w-full h-10 px-3 bg-slate-800 border border-slate-600 rounded-lg text-white appearance-none focus:border-blue-500 focus:outline-none text-sm"
                disabled={isBusy}
            >
                {Object.values(TargetLanguage).map((lang) => (
                <option key={lang} value={lang}>
                    {lang}
                </option>
                ))}
            </select>
            <div className="absolute inset-y-0 right-0 flex items-center px-2 pointer-events-none">
                <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
            </div>
            </div>
        </div>

        {/* Time Range Selection */}
        <div className="bg-slate-800/50 p-3 rounded-lg border border-slate-700/50">
            <div className="flex items-center text-slate-300 text-sm mb-2 font-medium">
                <Clock className="w-3.5 h-3.5 mr-2 text-blue-400" />
                Analysis Range (MM:SS)
            </div>
            <div className="flex items-center space-x-2">
                <div className="flex-1">
                    <label className="text-xs text-slate-500 mb-1 block">Start</label>
                    <input 
                        type="text" 
                        value={startStr}
                        onChange={handleStartChange}
                        onBlur={handleStartBlur}
                        disabled={!hasVideo || isBusy}
                        className={`w-full bg-slate-900 border rounded px-2 py-1.5 text-sm text-center font-mono outline-none focus:border-blue-500 ${
                            !TIME_FORMAT_REGEX.test(startStr) && startStr !== "" ? "border-red-500/50 text-red-200" : "border-slate-700"
                        }`}
                        placeholder="00:00"
                    />
                </div>
                <div className="text-slate-600 pt-5">-</div>
                <div className="flex-1">
                    <label className="text-xs text-slate-500 mb-1 block">End</label>
                    <input 
                        type="text" 
                        value={endStr}
                        onChange={handleEndChange}
                        onBlur={handleEndBlur}
                        disabled={!hasVideo || isBusy}
                        className={`w-full bg-slate-900 border rounded px-2 py-1.5 text-sm text-center font-mono outline-none focus:border-blue-500 ${
                            !TIME_FORMAT_REGEX.test(endStr) && endStr !== "" ? "border-red-500/50 text-red-200" : "border-slate-700"
                        }`}
                        placeholder="00:00"
                    />
                </div>
            </div>
        </div>
      </div>

      <div>
        <h2 className="text-xl font-bold text-white mb-1">3. Process</h2>
        <p className="text-slate-400 text-sm mb-3">
          {appState === AppState.PROCESSING
            ? `Processing ${formatTime(startTime)} - ${formatTime(endTime)} (${progress}%)`
            : appState === AppState.EXPORTING
            ? `Exporting Video (${progress}%)`
            : 'Capture text from video.'}
        </p>
        
        <div className="space-y-3">
            {/* Full Video Button */}
            <button
                onClick={handleProcessClick}
                disabled={!hasVideo || isBusy}
                className={`w-full flex items-center justify-center h-12 px-6 font-semibold rounded-lg transition-all ${
                !hasVideo
                    ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                    : appState === AppState.PROCESSING
                    ? 'bg-purple-600/50 text-white cursor-wait'
                    : 'bg-purple-600 hover:bg-purple-500 text-white shadow-lg hover:shadow-purple-500/25'
                }`}
            >
                {appState === AppState.PROCESSING ? (
                <>
                    <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                    Processing...
                </>
                ) : (
                <>
                    <Film className="w-5 h-5 mr-2" />
                    Process Selected Range
                </>
                )}
            </button>
            
            {/* Single Frame Button */}
            <button
            onClick={onAnalyze}
            disabled={!hasVideo || isBusy}
            className={`w-full flex items-center justify-center h-10 px-6 font-medium text-sm rounded-lg transition-all ${
                !hasVideo 
                ? 'bg-slate-700 text-slate-500 cursor-not-allowed' 
                : appState === AppState.ANALYZING
                ? 'bg-slate-600 text-slate-300 cursor-wait'
                : 'bg-slate-700 hover:bg-slate-600 text-white'
            }`}
            >
            {appState === AppState.ANALYZING ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
                <Scan className="w-4 h-4 mr-2" />
            )}
            Scan Current Frame Only
            </button>
        </div>

        {/* Progress Bar */}
        {(appState === AppState.PROCESSING || appState === AppState.EXPORTING) && (
            <div className="w-full bg-slate-800 rounded-full h-2.5 mt-4 overflow-hidden">
                <div 
                    className="bg-purple-500 h-2.5 rounded-full transition-all duration-300 ease-out" 
                    style={{ width: `${progress}%` }}
                ></div>
            </div>
        )}
      </div>

       {frameCount > 0 && (
        <div className="pt-4 border-t border-slate-700 space-y-2">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">Export</h2>
            <div className="flex items-center space-x-2">
                <span className="text-xs text-slate-500">FPS:</span>
                <select 
                    value={exportFps} 
                    onChange={(e) => setExportFps(Number(e.target.value))}
                    disabled={isBusy}
                    className="bg-slate-800 border border-slate-600 text-white text-xs rounded px-2 py-1 focus:outline-none"
                >
                    <option value={24}>24</option>
                    <option value={25}>25</option>
                    <option value={30}>30</option>
                    <option value={50}>50</option>
                    <option value={60}>60</option>
                </select>
            </div>
          </div>
          
          <button
            onClick={onDownloadJSON}
            disabled={isBusy}
            className="w-full flex items-center justify-center h-10 px-4 text-sm font-medium text-slate-300 bg-slate-800 border border-slate-600 rounded-lg hover:bg-slate-750 transition"
          >
            <Download className="w-4 h-4 mr-2" />
            Download Subtitles (JSON)
          </button>

          <button
            onClick={() => onExportVideo(exportFps)}
            disabled={isBusy}
            className={`w-full flex items-center justify-center h-10 px-4 text-sm font-medium rounded-lg border transition ${
                isBusy 
                ? 'bg-slate-800 border-slate-600 text-slate-500' 
                : 'bg-blue-900/30 border-blue-800 text-blue-200 hover:bg-blue-900/50'
            }`}
          >
            <Video className="w-4 h-4 mr-2" />
            Export Rendered Video
          </button>

          <p className="text-xs text-slate-500 mt-2 text-center">
            {frameCount} frame(s) analyzed
          </p>
        </div>
      )}
    </div>
  );
};

export default ControlPanel;