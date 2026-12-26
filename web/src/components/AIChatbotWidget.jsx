import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { aiApi } from '../utils/api.js';
import '../styles/chatbot.css';

// Helper ringan untuk merender format markdown sederhana (bold, list, bullet, line-breaks)
function renderFormattedMessage(text) {
  if (!text) return null;

  // Pisahkan per paragraf / baris
  const lines = text.split('\n');
  const elements = [];

  lines.forEach((line, lineIdx) => {
    const trimmed = line.trim();

    if (!trimmed) {
      elements.push(<div key={`br-${lineIdx}`} style={{ height: '6px' }} />);
      return;
    }

    // List item dengan angka (1. 2. dst)
    const isNumbered = /^\d+\.\s+(.+)/.exec(trimmed);
    // List item dengan bullet (- atau *)
    const isBullet = /^[-*]\s+(.+)/.exec(trimmed);

    let content = trimmed;
    let isListItem = false;

    if (isNumbered) {
      content = isNumbered[1];
      isListItem = true;
    } else if (isBullet) {
      content = isBullet[1];
      isListItem = true;
    }

    // Parsing sederhana untuk **bold** dan `code`
    const parts = content.split(/(\*\*.*?\*\*|`.*?`)/g).map((part, pIdx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={pIdx}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return <code key={pIdx}>{part.slice(1, -1)}</code>;
      }
      return part;
    });

    if (isListItem) {
      elements.push(
        <div key={`li-${lineIdx}`} style={{ display: 'flex', gap: '6px', margin: '3px 0 3px 6px' }}>
          <span style={{ color: '#2e5b32', fontWeight: 'bold' }}>•</span>
          <span style={{ flex: 1 }}>{parts}</span>
        </div>
      );
    } else {
      elements.push(
        <p key={`p-${lineIdx}`} style={{ margin: '0 0 4px 0' }}>
          {parts}
        </p>
      );
    }
  });

  return elements;
}

const QUICK_PROMPTS = [
  'Keputusan Mendesak Hari Ini',
  'SKU Wajib PO & Anggaran Restock',
  'Anomali & Pola Payday',
  'Kapasitas Rak & Performa Supplier',
  'SOP Inbound Dock',
  'Aturan Anti Self-Approval PO',
];

export default function AIChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'init',
      sender: 'ai',
      text: 'Halo! Saya asisten operasional SUSUNO. Ada yang bisa saya bantu terkait SOP gudang, alur Inbound/Outbound, atau panduan sistem hari ini?',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);
  const windowRef = useRef(null);

  // Fungsi untuk menempatkan chatbot selalu di paling atas stack Top Layer browser
  const bringToTop = useCallback(() => {
    const el = isOpen ? windowRef.current : launcherRef.current;
    if (!el || typeof el.showPopover !== 'function') return;

    try {
      if (el.matches && el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch (_) {}

    try {
      el.showPopover();
    } catch (_) {}
  }, [isOpen]);

  // Pantau setiap kali ada modal dialog yang terbuka (showModal) di seluruh aplikasi
  useEffect(() => {
    bringToTop();

    // Observe kapanpun ada <dialog> yang mendapatkan atribut open (showModal)
    const observer = new MutationObserver((mutations) => {
      let shouldPromote = false;
      for (const m of mutations) {
        if (
          m.type === 'attributes' &&
          m.attributeName === 'open' &&
          m.target &&
          m.target.tagName === 'DIALOG'
        ) {
          shouldPromote = true;
          break;
        }
      }
      if (shouldPromote) {
        bringToTop();
      }
    });

    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['open'],
      subtree: true,
    });

    return () => {
      observer.disconnect();
    };
  }, [bringToTop]);

  // Auto-scroll ke pesan terbaru
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
      inputRef.current?.focus();
    }
  }, [messages, isOpen, isLoading]);

  // Ref agar listener event eksternal selalu memakai handler terbaru
  const sendRef = useRef(null);
  useEffect(() => {
    const onExternalAsk = (event) => {
      const prompt = String(event?.detail?.prompt || '').trim();
      if (!prompt) return;
      setIsOpen(true);
      setTimeout(() => {
        if (typeof sendRef.current === 'function') {
          sendRef.current(prompt);
        }
      }, 60);
    };
    window.addEventListener('susuno:ask-ai', onExternalAsk);
    return () => window.removeEventListener('susuno:ask-ai', onExternalAsk);
  }, []);

  // Fungsi pengiriman pesan
  const handleSendMessage = async (textToSend) => {
    const query = typeof textToSend === 'string' ? textToSend.trim() : inputMessage.trim();
    if (!query || isLoading) return;

    const currentTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Tambahkan pesan user ke antarmuka
    const userMsg = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: query,
      time: currentTime,
    };

    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInputMessage('');
    setIsLoading(true);

    try {
      // Siapkan riwayat percakapan (dibatasi 10 pesan terakhir)
      const history = messages
        .filter((m) => m.id !== 'init' && m.text)
        .slice(-10)
        .map((m) => ({
          role: m.sender === 'user' ? 'user' : 'model',
          text: m.text,
        }));

      const res = await aiApi.chat({
        message: query,
        history: history,
      });

      const replyText = res.reply || 'Maaf, tidak ada tanggapan yang diterima dari server.';

      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          text: replyText,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      console.error('Chat error:', err);
      const isTimeout = err?.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-err-${Date.now()}`,
          sender: 'ai',
          text: isTimeout
            ? 'Permintaan ke AI melebihi batas waktu (timeout). Silakan coba kirim ulang pertanyaan Anda.'
            : 'Terjadi kendala teknis saat menghubungi server AI. Pastikan server backend SUSUNO aktif di port 5000.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };
  sendRef.current = handleSendMessage;

  // Reset percakapan
  const handleResetChat = () => {
    setMessages([
      {
        id: `init-${Date.now()}`,
        sender: 'ai',
        text: 'Percakapan telah direset. Silakan ajukan pertanyaan seputar operasional atau SOP gudang SUSUNO.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return createPortal(
    <>
      {/* Floating Edge-Docked Action Button — Native Top Layer Popover */}
      {!isOpen && (
        <button
          ref={launcherRef}
          popover="manual"
          className="susuno-ai-launcher"
          onClick={() => setIsOpen(true)}
          aria-label="Buka Chatbot AI SUSUNO"
          title="Buka AI Asisten SUSUNO"
        >
          <div className="susuno-ai-launcher-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 9V7c0-1.1-.9-2-2-2h-3c0-1.66-1.34-3-3-3S9 3.34 9 5H6c-1.1 0-2 .9-2 2v2c-1.66 0-3 1.34-3 3s1.34 3 3 3v4c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-4c1.66 0 3-1.34 3-3s-1.34-3-3-3zM9 13c-.83 0-1.5-.67-1.5-1.5S8.17 10 9 10s1.5.67 1.5 1.5S9.83 13 9 13zm7 4H8v-2h8v2zm-1-4c-.83 0-1.5-.67-1.5-1.5S14.17 10 15 10s1.5.67 1.5 1.5S15.83 13 15 13z" />
            </svg>
          </div>
          <span>SUSUNO AI Assistant</span>
        </button>
      )}

      {/* Pop-up Chat Window — Native Top Layer Popover */}
      {isOpen && (
        <div
          ref={windowRef}
          popover="manual"
          className="susuno-ai-window"
          role="dialog"
          aria-label="Jendela Chatbot SUSUNO"
        >
          {/* Header */}
          <div className="susuno-ai-header">
            <div className="susuno-ai-header-info">
              <div className="susuno-ai-header-avatar">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M20 9V7c0-1.1-.9-2-2-2h-3c0-1.66-1.34-3-3-3S9 3.34 9 5H6c-1.1 0-2 .9-2 2v2c-1.66 0-3 1.34-3 3s1.34 3 3 3v4c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-4c1.66 0 3-1.34 3-3s-1.34-3-3-3zM9 13c-.83 0-1.5-.67-1.5-1.5S8.17 10 9 10s1.5.67 1.5 1.5S9.83 13 9 13zm7 4H8v-2h8v2zm-1-4c-.83 0-1.5-.67-1.5-1.5S14.17 10 15 10s1.5.67 1.5 1.5S15.83 13 15 13z" />
                </svg>
              </div>
              <div className="susuno-ai-header-titles">
                <h4>SUSUNO AI Assistant</h4>
              </div>
            </div>
            <div className="susuno-ai-header-actions">
              <button
                className="susuno-ai-header-btn"
                onClick={handleResetChat}
                title="Bersihkan Percakapan"
                aria-label="Bersihkan Percakapan"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                  <path d="M21 3v5h-5" />
                  <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                  <path d="M3 21v-5h5" />
                </svg>
              </button>
              <button
                className="susuno-ai-header-btn"
                onClick={() => setIsOpen(false)}
                title="Tutup Chat"
                aria-label="Tutup Chat"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>

          {/* Messages Body */}
          <div className="susuno-ai-messages">
            {messages.map((m) => (
              <div key={m.id} className={`susuno-ai-bubble-row ${m.sender}`}>
                {m.sender === 'ai' && (
                  <div className="susuno-ai-avatar-tiny">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="10" rx="2" />
                      <circle cx="12" cy="5" r="2" />
                      <path d="M12 7v4" />
                      <line x1="8" y1="16" x2="8.01" y2="16" />
                      <line x1="16" y1="16" x2="16.01" y2="16" />
                    </svg>
                  </div>
                )}
                <div className="susuno-ai-bubble">
                  {renderFormattedMessage(m.text)}
                  <div className="susuno-ai-bubble-time">{m.time}</div>
                </div>
              </div>
            ))}

            {/* Typing Indicator saat menunggu jawaban */}
            {isLoading && (
              <div className="susuno-ai-bubble-row ai">
                <div className="susuno-ai-avatar-tiny">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="10" rx="2" />
                    <circle cx="12" cy="5" r="2" />
                    <path d="M12 7v4" />
                    <line x1="8" y1="16" x2="8.01" y2="16" />
                    <line x1="16" y1="16" x2="16.01" y2="16" />
                  </svg>
                </div>
                <div className="susuno-ai-typing">
                  <span className="susuno-ai-typing-dot" />
                  <span className="susuno-ai-typing-dot" />
                  <span className="susuno-ai-typing-dot" />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Suggestion Chips */}
          <div className="susuno-ai-chips-wrap">
            <div className="susuno-ai-chips-label">Pertanyaan Cepat:</div>
            <div className="susuno-ai-chips">
              {QUICK_PROMPTS.map((prompt, pIdx) => (
                <button
                  key={pIdx}
                  className="susuno-ai-chip"
                  onClick={() => handleSendMessage(prompt)}
                  disabled={isLoading}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Input Form */}
          <form
            className="susuno-ai-input-bar"
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
          >
            <input
              ref={inputRef}
              type="text"
              className="susuno-ai-input"
              placeholder="Tanyakan SOP gudang, PO, dock..."
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isLoading}
            />
            <button
              type="submit"
              className="susuno-ai-send-btn"
              disabled={isLoading || !inputMessage.trim()}
              title="Kirim Pertanyaan"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        </div>
      )}
    </>,
    document.body
  );
}
