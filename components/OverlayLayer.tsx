import React, { useState, useRef, useEffect } from 'react';
import { TranslatedItem } from '../types';

interface OverlayLayerProps {
  items: TranslatedItem[];
  showOriginal?: boolean;
  videoWidth: number;
  videoHeight: number;
  isEditing?: boolean;
  selectedItemId?: string | null;
  onSelect?: (id: string) => void;
  onUpdate?: (id: string, updates: Partial<TranslatedItem>) => void;
}

const OverlayLayer: React.FC<OverlayLayerProps> = ({ 
  items, 
  showOriginal = false, 
  videoWidth, 
  videoHeight,
  isEditing = false,
  selectedItemId,
  onSelect,
  onUpdate
}) => {
  // Drag State
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [initialBox, setInitialBox] = useState<number[] | null>(null);
  
  // Ref to track if we are dragging the selected item
  const dragItemRef = useRef<string | null>(null);

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (!isDragging || !dragStart || !initialBox || !dragItemRef.current || !onUpdate) return;

      const deltaX = e.clientX - dragStart.x;
      const deltaY = e.clientY - dragStart.y;

      // Convert pixel delta to 0-1000 coordinate space
      // If videoWidth is 0, avoid division by zero
      const scaleX = videoWidth > 0 ? 1000 / videoWidth : 0;
      const scaleY = videoHeight > 0 ? 1000 / videoHeight : 0;

      const moveX = deltaX * scaleX;
      const moveY = deltaY * scaleY;

      // [ymin, xmin, ymax, xmax]
      const [initYmin, initXmin, initYmax, initXmax] = initialBox;
      
      const boxWidth = initXmax - initXmin;
      const boxHeight = initYmax - initYmin;

      let newYmin = initYmin + moveY;
      let newXmin = initXmin + moveX;

      // Clamp to bounds
      newYmin = Math.max(0, Math.min(1000 - boxHeight, newYmin));
      newXmin = Math.max(0, Math.min(1000 - boxWidth, newXmin));

      const newBox = [
        newYmin,
        newXmin,
        newYmin + boxHeight,
        newXmin + boxWidth
      ];

      onUpdate(dragItemRef.current, { box_2d: newBox });
    };

    const handleGlobalMouseUp = () => {
      if (isDragging) {
        setIsDragging(false);
        setDragStart(null);
        setInitialBox(null);
        dragItemRef.current = null;
      }
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [isDragging, dragStart, initialBox, onUpdate, videoWidth, videoHeight]);


  if (!items || items.length === 0) return null;

  const handleMouseDown = (e: React.MouseEvent, item: TranslatedItem) => {
    if (!isEditing) return;
    
    e.preventDefault(); // Prevent text selection
    e.stopPropagation();

    if (onSelect) onSelect(item.id);
    
    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
    setInitialBox([...item.box_2d]);
    dragItemRef.current = item.id;
  };

  return (
    <div className={`absolute inset-0 overflow-hidden z-10 ${isEditing ? 'pointer-events-auto' : 'pointer-events-none'}`}>
      {items.map((item) => {
        const [ymin, xmin, ymax, xmax] = item.box_2d;

        const top = ymin / 10;
        const left = xmin / 10;
        const height = (ymax - ymin) / 10;
        const width = (xmax - xmin) / 10;
        
        const backgroundColor = 'rgba(0, 0, 0, 0.95)'; 
        const textColor = '#FFFFFF';
        
        const finalBg = showOriginal ? 'transparent' : backgroundColor;
        const finalColor = showOriginal ? 'transparent' : textColor;
        let border = showOriginal ? '2px solid rgba(255, 255, 255, 0.8)' : 'none';

        const isSelected = selectedItemId === item.id;
        if (isEditing) {
           border = isSelected 
             ? '2px solid #3b82f6' // Blue-500 active
             : '1px dashed rgba(255, 255, 255, 0.5)';
        }

        // SCALING LOGIC:
        // Input: item.font_size (pts/arbitrary units). Default 24.
        // Goal: Scale visibly with the video container.
        // Formula: (Base Size * 1.33 for pt->px) * (Current Height / 1000 Reference Height)
        const baseSize = item.font_size || 24;
        const scaledFontSizePx = baseSize * 1.33 * (videoHeight / 1000);

        return (
          <div
            key={item.id}
            onMouseDown={(e) => handleMouseDown(e, item)}
            className={`absolute flex items-center justify-center text-center px-1 overflow-hidden transition-colors duration-75 ${
                isEditing ? 'cursor-move hover:bg-black/40 pointer-events-auto' : 'pointer-events-none'
            }`}
            style={{
              top: `${top}%`,
              left: `${left}%`,
              height: `${height}%`,
              width: `${width}%`,
              backgroundColor: isEditing && !showOriginal ? 'rgba(0,0,0,0.5)' : finalBg,
              borderRadius: '2px',
              border: border,
              zIndex: isSelected || (isDragging && dragItemRef.current === item.id) ? 20 : 10,
              boxShadow: isSelected ? '0 0 0 2px rgba(0,0,0,0.5), 0 0 10px rgba(59, 130, 246, 0.5)' : 'none'
            }}
          >
            <span
              style={{
                fontSize: `${scaledFontSizePx}px`,
                lineHeight: '1.2',
                color: finalColor,
                fontWeight: 500,
                whiteSpace: 'pre-wrap', 
                userSelect: 'none',
                pointerEvents: 'none'
              }}
              className="font-sans antialiased w-full"
            >
              {showOriginal ? '' : item.translated_text}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export default OverlayLayer;