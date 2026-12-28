import { useCallback, useEffect, useRef, useState } from 'react';

/** Web Speech API 的最小结构类型（TS 的 lib.dom 里没有 SpeechRecognition）。 */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}
export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}
export interface SpeechRecognitionErrorEventLike {
  error?: string;
}
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort?(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}
export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/** 取浏览器实现的构造函数；不支持时返回 null（Safari/Firefox 旧版只有 webkit 前缀）。 */
export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface UseSpeechRecognitionOptions {
  /** 识别语言，默认 zh-CN。 */
  lang?: string;
  /** 每识别出一个最终片段回调一次（用于把文字追加进 textarea）。 */
  onFinalTranscript: (text: string) => void;
}

export interface UseSpeechRecognitionResult {
  supported: boolean;
  listening: boolean;
  error: string | null;
  start: () => void;
  stop: () => void;
  clearError: () => void;
}

export const SPEECH_ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': '麦克风权限被拒绝，请在浏览器设置里允许后重试',
  'service-not-allowed': '当前浏览器禁用了语音识别服务',
  'audio-capture': '没有检测到可用的麦克风',
  network: '语音识别服务网络异常，请稍后重试',
  'language-not-supported': '当前浏览器不支持中文语音识别',
  'no-speech': '没有听到声音，请靠近麦克风再试',
};

function speechErrorMessage(code: string | undefined): string {
  if (!code) return '语音识别出错，请稍后重试';
  if (code === 'aborted') return '';
  return SPEECH_ERROR_MESSAGES[code] ?? `语音识别出错（${code}）`;
}

/**
 * Web Speech API 听写 hook：
 * - 不支持：supported=false，调用方隐藏麦克风并提示；
 * - 支持：start() 开始连续听写（zh-CN），最终片段通过 onFinalTranscript 追加进讲稿；
 * - 空闲自动结束（onend）时若用户未主动停止则自动续听；
 * - 出错映射中文提示，组件卸载时清理识别实例。
 */
export function useSpeechRecognition(options: UseSpeechRecognitionOptions): UseSpeechRecognitionResult {
  const { lang = 'zh-CN', onFinalTranscript } = options;
  const [supported] = useState<boolean>(() => getSpeechRecognitionCtor() !== null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wantListeningRef = useRef(false);
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        /* 已停止时忽略 */
      }
    }
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (recognitionRef.current && wantListeningRef.current) return;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort?.();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
    }

    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      const results = event?.results;
      if (!results) return;
      for (let i = event.resultIndex; i < results.length; i += 1) {
        const result = results[i];
        if (result && result.isFinal && result.length > 0) {
          const trimmed = (result[0]?.transcript ?? '').trim();
          if (trimmed) onFinalRef.current(trimmed);
        }
      }
    };
    rec.onerror = (event) => {
      const code = event?.error;
      const msg = speechErrorMessage(code);
      if (msg) setError(msg);
      if (code !== 'no-speech' && code !== 'aborted') {
        wantListeningRef.current = false;
        setListening(false);
      }
    };
    rec.onend = () => {
      if (wantListeningRef.current) {
        // 浏览器连续识别空闲会自动结束，这里自动续听；失败则视为停止。
        try {
          rec.start();
          return;
        } catch {
          wantListeningRef.current = false;
        }
      }
      setListening(false);
      if (recognitionRef.current === rec) recognitionRef.current = null;
    };

    recognitionRef.current = rec;
    wantListeningRef.current = true;
    setError(null);
    try {
      rec.start();
      setListening(true);
    } catch {
      wantListeningRef.current = false;
      setListening(false);
      recognitionRef.current = null;
      setError('语音识别启动失败，请稍后重试');
    }
  }, [lang]);

  useEffect(
    () => () => {
      wantListeningRef.current = false;
      const rec = recognitionRef.current;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          if (rec.abort) rec.abort();
          else rec.stop();
        } catch {
          /* ignore */
        }
      }
      recognitionRef.current = null;
    },
    [],
  );

  const clearError = useCallback(() => setError(null), []);

  return { supported, listening, error, start, stop, clearError };
}
