import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AppState, TargetLanguage, FrameData, TranslatedItem } from './types';
import ControlPanel from './components/ControlPanel';
import EditorPanel from './components/EditorPanel';
import OverlayLayer from './components/OverlayLayer';
import { analyzeFrame, analyzeVideoClip } from './services/geminiService';
import { Loader2, AlertCircle, Edit, AlertTriangle, Video, Layers, Gauge } from 'lucide-react';

// Text wrapping helper for Canvas
const processTextLines = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
    const rawLines = text.split('\n');
    let finalLines: string[] = [];
    
    rawLines.forEach(line => {
        const words = line.split(' ');
        let currentLine = words[0];
        for (let i = 1; i < words.length; i++) {
             const word = words[i];
             const width = ctx.measureText(currentLine + " " + word).width;
             if (width < maxWidth) {
                 currentLine += " " + word;
             } else {
                 finalLines.push(currentLine);
                 currentLine = word;
             }
        }
        finalLines.push(currentLine);
    });
    return finalLines;
};

const App: React.FC = () => {
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [appState, setAppState] = useState<AppState>(AppState.IDLE);
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>(TargetLanguage.ENGLISH);
  const [analyzedFrames, setAnalyzedFrames] = useState<FrameData[]>([]);
  const [currentOverlay, setCurrentOverlay] = useState<TranslatedItem[]>([]);
  const [showOriginal, setShowOriginal] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [processingProgress, setProcessingProgress] = useState<number>(0);
  
  // Playback State for UI sync
  const [playbackTime, setPlaybackTime] = useState<number>(0);

  // Editor State
  const [isEditorOpen, setIsEditorOpen] = useState<boolean>(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Time Range State
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [startTime, setStartTime] = useState<number>(0);
  const [endTime, setEndTime] = useState<number>(0);

  // Process Dialog State
  const [showProcessConfirm, setShowProcessConfirm] = useState<boolean>(false);
  const [pendingProcessFps, setPendingProcessFps] = useState<number>(1);
  const [processMode, setProcessMode] = useState<'clip' | 'frames'>('clip');

  // Layout State
  const [overlayRect, setOverlayRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  // Audio Context Refs for Export Reuse
  const exportAudioContextRef = useRef<AudioContext | null>(null);
  const exportAudioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);

  // Ref to track app state in async loops and event handlers
  const appStateRef = useRef(appState);
  useEffect(() => {
    appStateRef.current = appState;
  }, [appState]);

  // HELPER: Find the active keyframe for a given time
  // Returns the latest frame with timestamp <= time
  const getActiveFrame = useCallback((frames: FrameData[], time: number): FrameData | undefined => {
    for (let i = frames.length - 1; i >= 0; i--) {
        if (frames[i].timestamp <= time) {
            return frames[i];
        }
    }
    return undefined;
  }, []);

  // Handle file upload
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      // Cleanup old audio context if exists
      if (exportAudioContextRef.current) {
          exportAudioContextRef.current.close();
          exportAudioContextRef.current = null;
          exportAudioSourceRef.current = null;
      }

      const url = URL.createObjectURL(file);
      setVideoSrc(url);
      setAnalyzedFrames([]);
      setCurrentOverlay([]);
      setError(null);
      setAppState(AppState.IDLE);
      setProcessingProgress(0);
      setStartTime(0);
      setEndTime(0);
      setPlaybackTime(0);
      setIsEditorOpen(false);
      setOverlayRect(null);
      setProcessMode('clip'); // Default to clip
    }
  };

  // Update Overlay Rect (Aspect Ratio Fit)
  const updateOverlayRect = useCallback(() => {
    if (!videoRef.current || !containerRef.current) return;
    const video = videoRef.current;
    const container = containerRef.current;
    
    // If video not ready or no dimensions, fallback
    if (!video.videoWidth || !video.videoHeight) return;

    const videoRatio = video.videoWidth / video.videoHeight;
    const containerRatio = container.clientWidth / container.clientHeight;

    let width, height, top, left;

    if (videoRatio > containerRatio) {
      // Video wider: fit width
      width = container.clientWidth;
      height = width / videoRatio;
      left = 0;
      top = (container.clientHeight - height) / 2;
    } else {
      // Video taller: fit height
      height = container.clientHeight;
      width = height * videoRatio;
      top = 0;
      left = (container.clientWidth - width) / 2;
    }

    setOverlayRect({ top, left, width, height });
  }, []);

  // Handle Video Metadata Loaded
  const handleLoadedMetadata = () => {
    if (videoRef.current) {
        const d = videoRef.current.duration;
        setVideoDuration(d);
        // Only set end time if it hasn't been set manually (or is 0)
        setEndTime(d); 
        updateOverlayRect();
    }
  };

  // Update container size and overlay rect on resize
  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        setContainerSize({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
        updateOverlayRect();
      }
    };
    
    window.addEventListener('resize', updateSize);
    updateSize(); 
    
    return () => window.removeEventListener('resize', updateSize);
  }, [videoSrc, updateOverlayRect]);

  // Update rect when layout mode changes
  useEffect(() => {
     // Delay slightly to allow transition
     const t = setTimeout(updateOverlayRect, 100);
     return () => clearTimeout(t);
  }, [isEditorOpen, updateOverlayRect]);


  // Sync video time with overlays
  const handleTimeUpdate = useCallback(() => {
    if (!videoRef.current || appStateRef.current === AppState.PROCESSING || appStateRef.current === AppState.EXPORTING) return;
    const currentTime = videoRef.current.currentTime;
    setPlaybackTime(currentTime);
    
    // Keyframe Logic: Persistent overlay based on latest preceding keyframe
    const frame = getActiveFrame(analyzedFrames, currentTime);
    
    if (frame) {
      setCurrentOverlay(frame.items);
    } else {
      setCurrentOverlay([]);
    }
  }, [analyzedFrames, getActiveFrame]); 

  // Playback Controls
  const togglePlayback = () => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
    } else {
      videoRef.current.pause();
    }
  };

  const handleSeek = (time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setPlaybackTime(time);
    }
  };

  // EDITOR OPERATIONS
  const handleUpdateItem = (id: string, updates: Partial<TranslatedItem>) => {
    const currentTime = videoRef.current?.currentTime || 0;
    
    setAnalyzedFrames(prevFrames => {
      // Find index of the active keyframe to update
      let activeIndex = -1;
      for (let i = prevFrames.length - 1; i >= 0; i--) {
        if (prevFrames[i].timestamp <= currentTime) {
            activeIndex = i;
            break;
        }
      }

      if (activeIndex === -1) return prevFrames;

      const newFrames = [...prevFrames];
      const activeFrame = newFrames[activeIndex];
      const newItems = activeFrame.items.map(item => 
        item.id === id ? { ...item, ...updates } : item
      );
      
      newFrames[activeIndex] = { ...activeFrame, items: newItems };
      return newFrames;
    });
    
    // Also update current view immediately for responsiveness
    setCurrentOverlay(prev => prev.map(item => item.id === id ? { ...item, ...updates } : item));
  };

  const handleDeleteItem = (id: string) => {
    const currentTime = videoRef.current?.currentTime || 0;
    setAnalyzedFrames(prevFrames => {
      let activeIndex = -1;
      for (let i = prevFrames.length - 1; i >= 0; i--) {
        if (prevFrames[i].timestamp <= currentTime) {
            activeIndex = i;
            break;
        }
      }

      if (activeIndex === -1) return prevFrames;

      const newFrames = [...prevFrames];
      const activeFrame = newFrames[activeIndex];
      const newItems = activeFrame.items.filter(i => i.id !== id);
      
      newFrames[activeIndex] = { ...activeFrame, items: newItems };
      return newFrames;
    });

    setCurrentOverlay(prev => prev.filter(i => i.id !== id));
    if (selectedItemId === id) setSelectedItemId(null);
  };

  const handleAddItem = () => {
    if (!videoRef.current) return;
    const currentTime = videoRef.current.currentTime;
    
    const newItem: TranslatedItem = {
      id: Math.random().toString(36).substring(2, 9),
      original_text: "",
      translated_text: "New Subtitle",
      detected_language: "Manual",
      box_2d: [900, 0, 1000, 1000], 
      text_color: "#FFFFFF",
      background_color: "#000000",
      font_size: 10 
    };

    setAnalyzedFrames(prevFrames => {
      // Logic: If close to an existing keyframe, update it. 
      // If far, create a new keyframe to start a new segment.
      
      const activeFrame = getActiveFrame(prevFrames, currentTime);
      const isClose = activeFrame && Math.abs(activeFrame.timestamp - currentTime) < 0.5;

      if (isClose && activeFrame) {
         // Update existing
         return prevFrames.map(f => f === activeFrame ? { ...f, items: [...f.items, newItem] } : f);
      } else {
         // Create new keyframe. 
         const prevItems = activeFrame ? [...activeFrame.items] : [];
         const newFrame = { timestamp: currentTime, items: [...prevItems, newItem] };
         return [...prevFrames, newFrame].sort((a, b) => a.timestamp - b.timestamp);
      }
    });

    setCurrentOverlay(prev => [...prev, newItem]);
    setSelectedItemId(newItem.id);
  };

  // Modify Start Time of current keyframe
  const handleFrameStartChange = (newTime: number) => {
    // Find the current active frame based on playback time
    const activeIndex = analyzedFrames.findIndex(f => f.timestamp <= playbackTime && 
        (analyzedFrames.indexOf(f) === analyzedFrames.length - 1 || analyzedFrames[analyzedFrames.indexOf(f) + 1].timestamp > playbackTime));
    
    if (activeIndex === -1) return;

    setAnalyzedFrames(prev => {
        const newFrames = [...prev];
        // Check for collision with next/prev frame logic if stricter validation needed
        newFrames[activeIndex] = { ...newFrames[activeIndex], timestamp: newTime };
        // Resort
        return newFrames.sort((a, b) => a.timestamp - b.timestamp);
    });
  };

  // Modify End Time (by moving the *next* clearing frame or creating one)
  const handleFrameEndChange = (newTime: number) => {
    const activeIndex = analyzedFrames.findIndex(f => f.timestamp <= playbackTime && 
        (analyzedFrames.indexOf(f) === analyzedFrames.length - 1 || analyzedFrames[analyzedFrames.indexOf(f) + 1].timestamp > playbackTime));
    
    if (activeIndex === -1) return;

    setAnalyzedFrames(prev => {
        const newFrames = [...prev];
        const nextFrame = newFrames[activeIndex + 1];

        // If next frame is empty (a stop frame), just move it
        if (nextFrame && nextFrame.items.length === 0) {
            newFrames[activeIndex + 1] = { ...nextFrame, timestamp: newTime };
        } else {
            // Otherwise, insert a new clearing frame at newTime
            // If nextFrame exists and newTime > nextFrame.timestamp, this might be weird (overlapping). 
            // We assume user knows what they are doing or we sort it out.
            const clearingFrame: FrameData = {
                timestamp: newTime,
                items: []
            };
            newFrames.push(clearingFrame);
        }
        
        return newFrames.sort((a, b) => a.timestamp - b.timestamp);
    });
  };


  // Capture Single Frame
  const handleAnalyzeFrame = async () => {
    // Allow analysis from IDLE, PAUSED, or PLAYING. Prevent if busy.
    if (!videoRef.current || appState === AppState.PROCESSING || appState === AppState.EXPORTING || appState === AppState.ANALYZING) return;
    
    const wasPlaying = !videoRef.current.paused;
    if (wasPlaying) videoRef.current.pause();

    setAppState(AppState.ANALYZING);
    setError(null);

    try {
      const video = videoRef.current;
      const scanTime = video.currentTime;
      const items = await captureAndAnalyze(video, scanTime);
      
      const newFrameData: FrameData = {
        timestamp: scanTime,
        items: items
      };

      setAnalyzedFrames(prev => {
        // 1. Remove collision at start time (replace)
        const frames = prev.filter(f => Math.abs(f.timestamp - scanTime) > 0.1);
        
        // 2. Add new frame
        frames.push(newFrameData);
        // Sort immediately to find neighbors
        frames.sort((a, b) => a.timestamp - b.timestamp);

        // 3. Auto-cutoff logic (max 1s duration for single scan)
        const currentIndex = frames.indexOf(newFrameData);
        const nextFrame = frames[currentIndex + 1];
        const cutoffTime = scanTime + 1.0;

        // If there is no next frame, OR the next frame is further than 1s away
        if (!nextFrame || nextFrame.timestamp > cutoffTime) {
            // Check if we already have a clearing frame exactly at cutoffTime (prevent duplicates)
            const collision = frames.some(f => Math.abs(f.timestamp - cutoffTime) < 0.1);
            if (!collision) {
                frames.push({
                    timestamp: cutoffTime,
                    items: []
                });
                // Re-sort
                frames.sort((a, b) => a.timestamp - b.timestamp);
            }
        }
        
        return frames;
      });

      setCurrentOverlay(items);

    } catch (err) {
      console.error(err);
      setError('Failed to analyze frame.');
    } finally {
      setAppState(AppState.IDLE); // Return to IDLE even if it was playing, to force user to resume if they want
    }
  };

  // Called when "Process" is clicked in Control Panel
  const handleRequestProcess = () => {
    // Always show confirmation/mode dialog
    setShowProcessConfirm(true);
  };

  // Wrapper to call the right function
  const confirmProcess = (keepExisting: boolean) => {
      setShowProcessConfirm(false);
      if (processMode === 'clip') {
          executeProcessVideoClip(keepExisting);
      } else {
          executeProcessVideoFrames(keepExisting, pendingProcessFps);
      }
  };

  // NEW: Process Video Clip Mode
  const executeProcessVideoClip = async (keepExisting: boolean) => {
      if (!videoRef.current) return;
      const video = videoRef.current;
      
      const trueDuration = video.duration || videoDuration;
      let effectiveEndTime = endTime;
      if (effectiveEndTime > trueDuration) effectiveEndTime = trueDuration;
  
      if (startTime < 0 || effectiveEndTime <= startTime) {
          setError(`Invalid time range.`);
          return;
      }

      setAppState(AppState.PROCESSING);
      setError(null);
      setProcessingProgress(0);
      setIsEditorOpen(false);

      if (!keepExisting) {
          setAnalyzedFrames([]);
      }

      let progressInterval: NodeJS.Timeout | null = null;

      try {
        // 1. Record the segment (Downscaled for API limit safety)
        const blob = await recordVideoSegment(video, startTime, effectiveEndTime);
        
        setProcessingProgress(50); // Recording done

        // Start simulated progress for the analysis phase
        // Takes a while for Gemini to process a video, so we slowly increment to 95%
        progressInterval = setInterval(() => {
            setProcessingProgress(prev => {
                if (prev >= 95) return prev;
                return prev + 1;
            });
        }, 800);

        // 2. Convert to Base64
        const base64Video = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const result = reader.result as string;
                resolve(result.split(',')[1]);
            };
            reader.readAsDataURL(blob);
        });

        // 3. Send to Gemini
        const clipItems = await analyzeVideoClip(base64Video, targetLanguage);
        
        // 4. Merge Data
        // Convert clip relative timestamps to absolute video timestamps
        const newFrames: FrameData[] = clipItems.reduce((acc: FrameData[], item) => {
            const absTime = startTime + item.timestamp_sec;
            
            // Safety: Ensure we don't add frames outside the selected range 
            // (allowing a small buffer for float precision)
            if (absTime > effectiveEndTime + 0.5) return acc;

            // Group by approximate timestamp (e.g. within 0.1s)
            let frame = acc.find(f => Math.abs(f.timestamp - absTime) < 0.1);
            
            // Also clean up item to be normal TranslatedItem
            const cleanItem: TranslatedItem = {
                id: item.id,
                original_text: item.original_text,
                translated_text: item.translated_text,
                detected_language: item.detected_language,
                box_2d: item.box_2d,
                text_color: item.text_color,
                background_color: item.background_color,
                font_size: item.font_size
            };

            if (frame) {
                frame.items.push(cleanItem);
            } else {
                acc.push({ timestamp: absTime, items: [cleanItem] });
            }
            return acc;
        }, []);

        // STRICT CUTOFF: Ensure a clearing frame exists at the end of the range
        // This stops text from persisting beyond the selected clip
        const cutoffExists = newFrames.some(f => Math.abs(f.timestamp - effectiveEndTime) < 0.1);
        if (!cutoffExists) {
             newFrames.push({ timestamp: effectiveEndTime, items: [] });
        }

        setAnalyzedFrames(prev => {
            const existing = keepExisting ? prev : [];
            // Merge simple: concat and sort
            return [...existing, ...newFrames].sort((a,b) => a.timestamp - b.timestamp);
        });

        setProcessingProgress(100);

      } catch (err) {
          console.error("Clip Processing Error", err);
          setError("Failed to process video clip. " + (err instanceof Error ? err.message : ""));
      } finally {
          if (progressInterval) clearInterval(progressInterval);
          setAppState(AppState.IDLE);
          video.currentTime = startTime;
          // Unmute in case it was muted
          video.muted = false;
      }
  };

  // Helper to record a specific segment of the video
  const recordVideoSegment = async (video: HTMLVideoElement, start: number, end: number): Promise<Blob> => {
      return new Promise(async (resolve, reject) => {
          try {
              video.pause();
              video.currentTime = start;
              
              await new Promise<void>(r => {
                 const onSeek = () => { video.removeEventListener('seeked', onSeek); r(); };
                 video.addEventListener('seeked', onSeek);
              });

              // DOWNSCALING LOGIC
              // To ensure payload fits within API limits (20MB) and processes fast.
              // We target a max dimension of 640px.
              const MAX_DIM = 640;
              let w = video.videoWidth;
              let h = video.videoHeight;
              const ratio = w / h;
              if (w > MAX_DIM || h > MAX_DIM) {
                  if (w > h) {
                      w = MAX_DIM;
                      h = MAX_DIM / ratio;
                  } else {
                      h = MAX_DIM;
                      w = MAX_DIM * ratio;
                  }
              }
              // Align to 2 for codec compatibility
              w = Math.floor(w / 2) * 2;
              h = Math.floor(h / 2) * 2;

              // Create canvas for recording
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { alpha: false });
              if (!ctx) throw new Error("No Canvas Context");

              // 5 FPS is enough for text detection timing, saves massive bandwidth
              const stream = canvas.captureStream(5); 
              const recorder = new MediaRecorder(stream, { 
                  mimeType: 'video/webm', // Browser default WebM
                  videoBitsPerSecond: 250000 // 250kbps is enough for low-res text
              });
              const chunks: Blob[] = [];

              recorder.ondataavailable = (e) => {
                  if (e.data.size > 0) chunks.push(e.data);
              };

              recorder.onstop = () => {
                  resolve(new Blob(chunks, { type: 'video/webm' }));
              };

              recorder.start();
              video.muted = true; // Mute while fast capturing if needed, but we play normally
              await video.play();

              // Drawing Loop
              const draw = () => {
                  if (video.paused || video.ended || video.currentTime >= end) {
                      recorder.stop();
                      video.pause();
                      return;
                  }
                  // Draw scaled
                  ctx.drawImage(video, 0, 0, w, h);
                  // Update progress roughly
                  const percent = Math.min(50, Math.round(((video.currentTime - start) / (end - start)) * 50));
                  setProcessingProgress(percent);
                  requestAnimationFrame(draw);
              };
              draw();

          } catch (e) {
              reject(e);
          }
      });
  };

  // Original Logic: Process Frame by Frame (Renamed)
  const executeProcessVideoFrames = async (keepExisting: boolean, fps: number = 1) => {
    // Prevent re-entry if already processing/exporting
    if (!videoRef.current || appState === AppState.PROCESSING || appState === AppState.EXPORTING || appState === AppState.ANALYZING) return;
    
    const video = videoRef.current;
    
    const trueDuration = video.duration || videoDuration;
    let effectiveEndTime = endTime;
    if (effectiveEndTime > trueDuration) effectiveEndTime = trueDuration;

    if (startTime < 0 || effectiveEndTime <= startTime) {
        setError(`Invalid time range.`);
        return;
    }

    setAppState(AppState.PROCESSING); // This shows the loading screen
    setError(null);
    setProcessingProgress(0);
    setIsEditorOpen(false);
    
    // Clear data if requested
    if (!keepExisting) {
        setAnalyzedFrames([]);
    }

    video.pause();
    
    const seekTo = (time: number) => new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = time;
    });

    try {
      const interval = 1.0 / fps; 
      const durationToScan = effectiveEndTime - startTime;
      
      // Temporary storage for logic within the loop
      // We start with existing frames if keeping, or empty
      let currentFramesState = keepExisting ? [...analyzedFrames] : [];
      
      for (let t = startTime; t < effectiveEndTime; t += interval) {
        await seekTo(t);
        const percent = durationToScan > 0 ? Math.round(((t - startTime) / durationToScan) * 100) : 0;
        setProcessingProgress(percent);

        // Get new items from AI
        const rawItems = await captureAndAnalyze(video, t);
        
        // LOGIC: Reuse IDs and Stabilize Visuals
        
        // Find the immediately preceding keyframe (closest before t)
        let prevFrame: FrameData | undefined;
        const candidates = currentFramesState.filter(f => f.timestamp < t);
        if (candidates.length > 0) {
            prevFrame = candidates.sort((a, b) => b.timestamp - a.timestamp)[0];
        }

        let processedItems = rawItems;

        if (prevFrame && prevFrame.items.length > 0) {
            processedItems = rawItems.map(newItem => {
                // Try to find a match in the previous frame
                const match = prevFrame!.items.find(prevItem => {
                        // 1. Text Identity: Use Normalized Original Text
                        const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
                        
                        const pText = normalize(prevItem.original_text || "");
                        const nText = normalize(newItem.original_text || "");
                        const pTrans = normalize(prevItem.translated_text || "");
                        const nTrans = normalize(newItem.translated_text || "");

                        // Primary check: Original Text (if available and significant)
                        // Fallback: Translated Text
                        let textMatch = false;
                        if (pText.length > 0 && nText.length > 0) {
                            textMatch = pText === nText;
                        } else {
                            textMatch = pTrans === nTrans;
                        }

                        if (!textMatch) return false;

                        // 2. Spatial Coherence
                        // Check distance between centers to handle slight jitter or drift
                        const prevCenterY = (prevItem.box_2d[0] + prevItem.box_2d[2]) / 2;
                        const newCenterY = (newItem.box_2d[0] + newItem.box_2d[2]) / 2;
                        const prevCenterX = (prevItem.box_2d[1] + prevItem.box_2d[3]) / 2;
                        const newCenterX = (newItem.box_2d[1] + newItem.box_2d[3]) / 2;
                        
                        const dist = Math.sqrt(Math.pow(prevCenterY - newCenterY, 2) + Math.pow(prevCenterX - newCenterX, 2));
                        
                        // Tolerance: 100 units (10% of canvas)
                        return dist < 100; 
                });

                if (match) {
                    // STABILIZATION:
                    // Reuse ID and lock visual properties to previous frame.
                    // This "squashes" visual changes into a static block.
                    return { 
                        ...newItem, 
                        id: match.id,
                        box_2d: [...match.box_2d], 
                        text_color: match.text_color,
                        background_color: match.background_color,
                        font_size: match.font_size
                    };
                }
                return newItem;
            });
        }

        // CONSOLIDATION:
        // If the processed items map 1:1 to previous frame items (via IDs we just reused), 
        // we consider them part of the same "span" and do not add a new keyframe.
        if (prevFrame && prevFrame.items.length === processedItems.length) {
            const isIdentical = prevFrame.items.every((pItem) => {
                // Since we stabilized IDs in the map step above, existence of ID proves matching
                return processedItems.some(nItem => nItem.id === pItem.id);
            });

            if (isIdentical) {
                // Skip redundant frame -> This merges the timespan
                continue;
            }
        }

        // Update local state tracker
        // Remove any existing frame at this exact timestamp to avoid duplicates if we are "keeping" but re-processing same range
        currentFramesState = currentFramesState.filter(f => Math.abs(f.timestamp - t) > (interval * 0.5));
        currentFramesState.push({ timestamp: t, items: processedItems });
        currentFramesState.sort((a,b) => a.timestamp - b.timestamp);

        // Update React State
        setAnalyzedFrames([...currentFramesState]);
      }
      setProcessingProgress(100);

    } catch (err) {
      console.error("Processing error:", err);
      setError("An error occurred while processing the video.");
    } finally {
      setAppState(AppState.IDLE);
      video.currentTime = startTime; 
    }
  };

  const captureAndAnalyze = async (video: HTMLVideoElement, time: number): Promise<TranslatedItem[]> => {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const base64Image = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
    return await analyzeFrame(base64Image, targetLanguage);
  };

  const handleDownloadJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(analyzedFrames, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "translation_data.json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  const handleExportVideo = async (fps: number) => {
    const video = videoRef.current;
    if (!video || !analyzedFrames.length) return;

    if (!video.videoWidth || !video.videoHeight) {
        setError("Video dimensions not available.");
        return;
    }

    setAppState(AppState.EXPORTING);
    setIsEditorOpen(false);
    setProcessingProgress(0);
    setError(null);

    // 1. Setup Canvas
    const canvas = document.createElement('canvas');
    // Set dimensions once and DO NOT touch them during recording
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { alpha: false }); 
    if (!ctx) {
        setError("Failed to create canvas for export");
        setAppState(AppState.IDLE);
        return;
    }

    // Initialize with a frame immediately to ensure stream has data
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // 2. Setup Stream & Audio
    const canvasStream = canvas.captureStream(fps);
    
    // Audio Handling with Reuse logic
    try {
        if (!exportAudioContextRef.current) {
            exportAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
        const audioCtx = exportAudioContextRef.current;
        if (audioCtx.state === 'suspended') {
             await audioCtx.resume();
        }
        
        // Reuse or create source node
        if (!exportAudioSourceRef.current) {
             exportAudioSourceRef.current = audioCtx.createMediaElementSource(video);
        }
        
        const source = exportAudioSourceRef.current;
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        source.connect(audioCtx.destination); // Connect to output so user hears it too
        
        const audioTrack = dest.stream.getAudioTracks()[0];
        if (audioTrack) {
            canvasStream.addTrack(audioTrack);
        }
    } catch (e) {
        console.warn("Audio export setup failed (CORS or state issue):", e);
    }

    // 3. MimeType Selection
    const mimeTypes = [
        'video/mp4', 
        'video/webm;codecs=h264',
        'video/webm;codecs=vp9',
        'video/webm'
    ];

    let selectedMimeType = '';
    for (const type of mimeTypes) {
        if (MediaRecorder.isTypeSupported(type)) {
            selectedMimeType = type;
            break;
        }
    }

    const options: MediaRecorderOptions = {
        videoBitsPerSecond: 8000000
    };
    if (selectedMimeType) {
        options.mimeType = selectedMimeType;
    }

    let recorder: MediaRecorder;
    try {
        recorder = new MediaRecorder(canvasStream, options);
    } catch (e) {
        console.error("MediaRecorder init failed", e);
        setError("Failed to initialize video recorder. Your browser may not support this format.");
        setAppState(AppState.IDLE);
        return;
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
            chunks.push(e.data);
        }
    };

    recorder.onstop = () => {
        if (chunks.length === 0) {
            setError("Recording failed: No data generated (0 bytes). Browser may restrict capture.");
            setAppState(AppState.IDLE);
            return;
        }

        const finalType = selectedMimeType || 'video/webm';
        const blob = new Blob(chunks, { type: finalType });
        const url = URL.createObjectURL(blob);
        
        let ext = 'webm';
        if (finalType.includes('mp4')) ext = 'mp4';
        
        const a = document.createElement('a');
        a.href = url;
        a.download = `translated_video.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        setAppState(AppState.IDLE);
        setProcessingProgress(0);
    };

    // 4. Drawing Loop
    const drawFrame = () => {
        // Stop conditions
        if (appStateRef.current !== AppState.EXPORTING) return;
        
        // Draw Video
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // Draw Overlays
        const frame = getActiveFrame(analyzedFrames, video.currentTime);
        if (frame && frame.items) {
            frame.items.forEach(item => {
                const [ymin, xmin, ymax, xmax] = item.box_2d;
                const top = (ymin / 1000) * canvas.height;
                const left = (xmin / 1000) * canvas.width;
                const height = ((ymax - ymin) / 1000) * canvas.height;
                const width = ((xmax - xmin) / 1000) * canvas.width;

                ctx.fillStyle = "rgba(0, 0, 0, 0.95)";
                ctx.fillRect(left, top, width, height);

                // MATCHING LOGIC:
                // 1. Font Size: Scale from base (pt->px factor * videoHeight ratio)
                const baseSize = item.font_size || 24;
                const scaledFontSize = baseSize * 1.33 * (canvas.height / 1000);
                
                ctx.font = `500 ${scaledFontSize}px Inter, sans-serif`;
                ctx.fillStyle = "#FFFFFF";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle"; // Base for single line, manually adjusted for multi-line

                // 2. Text Wrapping
                const lines = processTextLines(ctx, item.translated_text, width);
                
                // 3. Vertical Centering
                const lineHeight = scaledFontSize * 1.2;
                const totalTextHeight = lines.length * lineHeight;
                const startY = top + (height - totalTextHeight) / 2 + (lineHeight / 2);

                lines.forEach((line, index) => {
                     ctx.fillText(line, left + width / 2, startY + index * lineHeight);
                });
            });
        }

        if (video.ended || video.paused) {
            // Check if it's truly the end or just a stutter
             if (video.ended || video.currentTime >= video.duration) {
                recorder.stop();
                return;
             }
        }

        setProcessingProgress(Math.round((video.currentTime / video.duration) * 100));
        requestAnimationFrame(drawFrame);
    };

    // 5. Start Sequence
    try {
        video.pause();
        video.currentTime = 0;
        
        // Wait for seek to complete
        await new Promise<void>((resolve) => {
            const onSeeked = () => {
                video.removeEventListener('seeked', onSeeked);
                resolve();
            };
            if (video.seeking) {
                video.addEventListener('seeked', onSeeked);
            } else {
                resolve();
            }
        });

        // Start recording BEFORE playing
        recorder.start(1000); 
        
        await video.play();
        drawFrame();

    } catch(e) {
        console.error("Playback failed during export", e);
        setError("Playback failed. Please interact with the page first.");
        if (recorder.state !== 'inactive') recorder.stop();
        setAppState(AppState.IDLE);
    }
  };

  // Derive active timestamp for editor display
  let activeFrameIndex = -1;
  for (let i = analyzedFrames.length - 1; i >= 0; i--) {
    if (analyzedFrames[i].timestamp <= playbackTime) {
        activeFrameIndex = i;
        break;
    }
  }
  
  const activeFrame = activeFrameIndex !== -1 ? analyzedFrames[activeFrameIndex] : undefined;
  
  // Calculate End Time for the current span
  let activeFrameEndTime: number | undefined;
  if (activeFrame) {
      if (activeFrameIndex < analyzedFrames.length - 1) {
          activeFrameEndTime = analyzedFrames[activeFrameIndex + 1].timestamp;
      } else {
          activeFrameEndTime = videoDuration;
      }
  }

  const hasExistingData = analyzedFrames.length > 0;

  return (
    <div className="min-h-screen bg-slate-900 text-slate-200 overflow-hidden flex flex-col">
      <header className="border-b border-slate-800 bg-slate-950/50 backdrop-blur-sm sticky top-0 z-50 flex-none">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="bg-blue-600 w-8 h-8 rounded-lg flex items-center justify-center">
               <span className="text-white font-bold">V</span>
            </div>
            <h1 className="text-xl font-bold bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
              VisionTranslate
            </h1>
          </div>
          <div className="flex items-center space-x-4">
             {analyzedFrames.length > 0 && !isEditorOpen && (
                <button 
                    onClick={() => setIsEditorOpen(true)}
                    className="flex items-center px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-full shadow-lg transition-all"
                >
                    <Edit className="w-4 h-4 mr-2" />
                    Open Editor
                </button>
             )}
             
             {!process.env.API_KEY && (
               <span className="text-red-400 text-xs flex items-center border border-red-900/50 bg-red-950/30 px-3 py-1 rounded-full">
                 <AlertCircle className="w-3 h-3 mr-1" />
                 Missing API Key
               </span>
             )}
          </div>
        </div>
      </header>

      <main className={`flex-1 overflow-y-auto ${!isEditorOpen ? 'max-w-7xl mx-auto px-4 py-8 w-full' : 'flex'}`}>
        
        {/* If Editor Open, Layout Changes to Split Screen */}
        <div className={isEditorOpen ? "flex-1 flex" : "grid grid-cols-1 lg:grid-cols-12 gap-8"}>
          
          {/* Main Video Area */}
          <div className={isEditorOpen ? "flex-1 flex flex-col p-6 items-center justify-center bg-black/40" : "lg:col-span-8 space-y-4"}>
            <div 
              ref={containerRef}
              className={`relative bg-black rounded-xl overflow-hidden shadow-2xl border border-slate-800 group ${isEditorOpen ? 'max-h-[80vh] w-auto aspect-video' : 'w-full aspect-video'}`}
              onClick={() => {
                  if (!isEditorOpen && videoRef.current) {
                      if (videoRef.current.paused) videoRef.current.play();
                      else videoRef.current.pause();
                  }
              }}
            >
              {!videoSrc ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500">
                   <p>Upload a video to get started</p>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    src={videoSrc}
                    className="w-full h-full object-contain"
                    controls={appState !== AppState.PROCESSING && appState !== AppState.EXPORTING}
                    onTimeUpdate={handleTimeUpdate}
                    onLoadedMetadata={handleLoadedMetadata}
                    onPlay={() => {
                        // Guard against overwriting EXPORTING/PROCESSING state
                        if (appStateRef.current !== AppState.EXPORTING && appStateRef.current !== AppState.PROCESSING) {
                            setAppState(AppState.PLAYING);
                        }
                    }}
                    onPause={() => {
                         if (appStateRef.current !== AppState.EXPORTING && appStateRef.current !== AppState.PROCESSING) {
                            setAppState(AppState.PAUSED);
                         }
                    }}
                    crossOrigin="anonymous"
                  />
                  
                  {appState !== AppState.EXPORTING && (
                    <div className="absolute inset-0 pointer-events-none">
                        <div 
                            style={{
                                position: 'absolute',
                                top: overlayRect?.top ?? 0,
                                left: overlayRect?.left ?? 0,
                                width: overlayRect?.width ?? '100%',
                                height: overlayRect?.height ?? '100%',
                            }}
                        >
                            <OverlayLayer 
                                items={currentOverlay} 
                                showOriginal={showOriginal}
                                videoWidth={overlayRect?.width ?? containerSize.width}
                                videoHeight={overlayRect?.height ?? containerSize.height}
                                isEditing={isEditorOpen}
                                selectedItemId={selectedItemId}
                                onSelect={setSelectedItemId}
                                onUpdate={handleUpdateItem}
                            />
                        </div>
                    </div>
                  )}

                  {(appState === AppState.PROCESSING || appState === AppState.EXPORTING) && (
                    <div className="absolute inset-0 bg-black/50 backdrop-blur-sm flex flex-col items-center justify-center z-20">
                         <div className="bg-slate-900 p-6 rounded-2xl border border-slate-700 shadow-2xl flex flex-col items-center max-w-sm w-full">
                            <Loader2 className="w-10 h-10 text-purple-500 animate-spin mb-4" />
                            <h3 className="text-white font-bold text-lg mb-1">
                                {appState === AppState.EXPORTING ? 'Rendering Video...' : 'Analyzing Video'}
                            </h3>
                            <div className="w-full bg-slate-800 rounded-full h-2 mb-2">
                                <div className="bg-purple-500 h-2 rounded-full transition-all duration-300" style={{ width: `${processingProgress}%` }}></div>
                            </div>
                            <span className="text-xs text-slate-500 font-mono">{processingProgress}% Complete</span>
                            {appState === AppState.EXPORTING && (
                                <p className="text-xs text-slate-400 mt-2">Do not switch tabs.</p>
                            )}
                         </div>
                    </div>
                  )}
                </>
              )}
            </div>
            
            {!isEditorOpen && videoSrc && (
                <div className="flex justify-between items-center bg-slate-850 p-4 rounded-lg border border-slate-700 mt-4 w-full">
                  <div className="flex items-center space-x-4">
                     <div className="text-xs text-slate-400">
                       Frames Analyzed: <span className="text-white font-mono">{analyzedFrames.length}</span>
                     </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-sm text-slate-400">View:</span>
                    <div className="flex bg-slate-800 rounded-lg p-1 border border-slate-600">
                      <button onClick={() => setShowOriginal(false)} className={`px-3 py-1 text-xs rounded-md transition-all ${!showOriginal ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>Translated</button>
                      <button onClick={() => setShowOriginal(true)} className={`px-3 py-1 text-xs rounded-md transition-all ${showOriginal ? 'bg-slate-600 text-white' : 'text-slate-400'}`}>Original</button>
                    </div>
                  </div>
                </div>
            )}
            
            {error && !isEditorOpen && (
              <div className="bg-red-500/10 border border-red-500/50 text-red-200 p-4 rounded-lg text-sm flex items-start w-full mt-4">
                <AlertCircle className="w-5 h-5 mr-2 flex-shrink-0 mt-0.5" />
                {error}
              </div>
            )}
          </div>

          {/* Right Panel: Control or Editor */}
          {isEditorOpen ? (
            <div className="w-96 flex-none z-40">
                <EditorPanel 
                    currentTimestamp={playbackTime}
                    duration={videoDuration}
                    isPlaying={appState === AppState.PLAYING}
                    onTogglePlay={togglePlayback}
                    onSeek={handleSeek}
                    items={currentOverlay}
                    selectedItemId={selectedItemId}
                    onSelectItem={setSelectedItemId}
                    onUpdateItem={handleUpdateItem}
                    onDeleteItem={handleDeleteItem}
                    onAddItem={handleAddItem}
                    onClose={() => setIsEditorOpen(false)}
                    activeFrameTimestamp={activeFrame?.timestamp}
                    activeFrameEndTime={activeFrameEndTime}
                    onFrameStartChange={handleFrameStartChange}
                    onFrameEndChange={handleFrameEndChange}
                />
            </div>
          ) : (
            <div className="lg:col-span-4">
                <ControlPanel
                onUpload={handleFileUpload}
                targetLanguage={targetLanguage}
                setTargetLanguage={setTargetLanguage}
                onAnalyze={handleAnalyzeFrame}
                onProcessFullVideo={handleRequestProcess}
                appState={appState}
                hasVideo={!!videoSrc}
                frameCount={analyzedFrames.length}
                onDownloadJSON={handleDownloadJSON}
                onExportVideo={handleExportVideo}
                progress={processingProgress}
                videoDuration={videoDuration}
                startTime={startTime}
                setStartTime={setStartTime}
                endTime={endTime}
                setEndTime={setEndTime}
                onError={setError}
                />
            </div>
          )}
        </div>
      </main>

      {/* Confirmation Dialog */}
      {showProcessConfirm && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4">
            <div className="bg-slate-900 rounded-xl border border-slate-700 shadow-2xl max-w-md w-full p-6">
                <div className={`flex items-center mb-4 ${hasExistingData ? 'text-amber-400' : 'text-white'}`}>
                    {hasExistingData ? <AlertTriangle className="w-6 h-6 mr-2" /> : <Video className="w-6 h-6 mr-2 text-blue-500" />}
                    <h2 className="text-xl font-bold text-white">Process Video Range</h2>
                </div>
                <p className="text-slate-300 mb-6 text-sm">
                    {hasExistingData 
                        ? "You have existing translations. Do you want to overwrite them or append the new range?" 
                        : "Select an analysis mode to begin translating the video range."}
                </p>

                {/* Mode Selection */}
                <div className="bg-slate-800 p-4 rounded-lg mb-6 border border-slate-700">
                    <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3 block">Analysis Mode</label>
                    <div className="space-y-3">
                        <label className={`flex items-center p-3 rounded-lg border cursor-pointer transition-all ${processMode === 'clip' ? 'bg-blue-900/30 border-blue-500' : 'bg-slate-900 border-slate-700 hover:border-slate-600'}`}>
                            <input 
                                type="radio" 
                                name="processMode" 
                                checked={processMode === 'clip'} 
                                onChange={() => setProcessMode('clip')}
                                className="w-4 h-4 text-blue-600 bg-slate-700 border-slate-500 focus:ring-blue-600 focus:ring-2"
                            />
                            <div className="ml-3">
                                <div className="flex items-center text-sm font-medium text-white">
                                    <Video className="w-4 h-4 mr-2 text-blue-400" />
                                    Video Clip Analysis
                                </div>
                                <p className="text-xs text-slate-400 mt-1">Sends the entire video clip to Gemini. Faster and better context awareness. (Default)</p>
                            </div>
                        </label>

                        <div className={`rounded-lg border transition-all ${processMode === 'frames' ? 'bg-blue-900/30 border-blue-500' : 'bg-slate-900 border-slate-700 hover:border-slate-600'}`}>
                            <label className="flex items-center p-3 cursor-pointer">
                                <input 
                                    type="radio" 
                                    name="processMode" 
                                    checked={processMode === 'frames'} 
                                    onChange={() => setProcessMode('frames')}
                                    className="w-4 h-4 text-blue-600 bg-slate-700 border-slate-500 focus:ring-blue-600 focus:ring-2"
                                />
                                <div className="ml-3">
                                    <div className="flex items-center text-sm font-medium text-white">
                                        <Layers className="w-4 h-4 mr-2 text-purple-400" />
                                        Frame by Frame
                                    </div>
                                    <p className="text-xs text-slate-400 mt-1">Scans individual frames based on FPS setting. More control but slower.</p>
                                </div>
                            </label>

                            {/* Analysis Speed Slider - Only visible when Frame by Frame is selected */}
                            {processMode === 'frames' && (
                                <div className="px-3 pb-3 pl-10">
                                    <div className="flex justify-between items-center mb-2">
                                        <span className="text-xs text-slate-400 font-medium flex items-center">
                                            <Gauge className="w-3 h-3 mr-1" /> Analysis Speed
                                        </span>
                                        <span className="text-xs text-blue-400 font-mono">{pendingProcessFps} FPS</span>
                                    </div>
                                    <input 
                                        type="range" min="1" max="10" step="1" 
                                        value={pendingProcessFps} 
                                        onChange={(e) => setPendingProcessFps(Number(e.target.value))}
                                        className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
                                    />
                                    <p className="text-[10px] text-slate-500 mt-1">
                                        Higher FPS = smoother text changes but slower processing.
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex space-x-3">
                    <button 
                        onClick={() => setShowProcessConfirm(false)}
                        className="flex-1 px-4 py-2 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-800 transition"
                    >
                        Cancel
                    </button>
                    {hasExistingData ? (
                        <>
                            <button 
                                onClick={() => confirmProcess(true)}
                                className="flex-1 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition font-medium"
                            >
                                Append
                            </button>
                            <button 
                                onClick={() => confirmProcess(false)}
                                className="flex-1 px-4 py-2 rounded-lg bg-red-600 text-white hover:bg-red-500 transition font-medium"
                            >
                                Overwrite
                            </button>
                        </>
                    ) : (
                        <button 
                            onClick={() => confirmProcess(false)}
                            className="flex-[2] px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition font-medium shadow-lg hover:shadow-blue-500/25 flex items-center justify-center"
                        >
                            {processMode === 'clip' ? <Video className="w-4 h-4 mr-2" /> : <Layers className="w-4 h-4 mr-2" />}
                            Start Analysis
                        </button>
                    )}
                </div>
            </div>
        </div>
      )}
    </div>
  );
};

export default App;