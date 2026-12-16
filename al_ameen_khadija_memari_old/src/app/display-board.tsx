import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getApiBase, imageUrl } from '../lib/api';

type BoardData = any;
const POLL_MS = 20_000;

const timeText = () => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date());

export default function DisplayBoard() {
  const [data, setData] = useState<BoardData>(null), [error, setError] = useState(''), [clock, setClock] = useState(timeText());
  const [noticeIndex, setNoticeIndex] = useState(0), [resultPage, setResultPage] = useState(0), [routineTick, setRoutineTick] = useState(0), [playlistIndex, setPlaylistIndex] = useState(0), [videoIndex, setVideoIndex] = useState(0);
  const load = async () => {
    try {
      const response = await fetch(`${getApiBase()}/api/display-board/public`);
      const next = await response.json();
      if (!response.ok) throw new Error(next.message || 'Display board could not load.');
      setData(next); setError('');
    } catch (e: any) { setError(e.message || 'Display board could not load.'); }
  };
  useEffect(() => { void load(); const id = setInterval(() => void load(), POLL_MS); return () => clearInterval(id); }, []);
  useEffect(() => { const id = setInterval(() => setClock(timeText()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => { setNoticeIndex(0); setResultPage(0); }, [data?.mode, data?.result?.exam?.id]);
  useEffect(() => {
    const len = data?.playlist?.length || 0;
    if (len > 0 && playlistIndex >= len) setPlaylistIndex(0);
  }, [data?.playlist?.length, playlistIndex]);
  useEffect(() => { if (data?.mode !== 'notice') return; const id = setInterval(() => setNoticeIndex(old => ((data.notices || []).length ? (old + 1) % data.notices.length : 0)), 5_000); return () => clearInterval(id); }, [data?.mode, data?.notices?.length]);
  useEffect(() => { if (data?.mode !== 'routine') return; const id = setInterval(() => setRoutineTick(old => old + 1), 5_000); return () => clearInterval(id); }, [data?.mode]);
  useEffect(() => {
    if (data?.mode !== 'playlist') return;
    const items = data.playlist || [];
    if (!items.length) return;
    const currentItem = items[playlistIndex % items.length];
    if (currentItem?.mode === 'video') {
      // Do NOT auto-rotate on 5s timer while a video is playing; VideoSlide calls onEnded when finished.
      return;
    }
    const id = setTimeout(() => {
      setPlaylistIndex(old => (old + 1) % items.length);
      setResultPage(old => old + 1);
    }, 5_000);
    return () => clearTimeout(id);
  }, [data?.mode, data?.playlist, playlistIndex]);
  useEffect(() => { if (data?.mode !== 'result') return; const pages = Math.max(1, Math.ceil((data?.result?.students?.length || 0) / 12)); const id = setInterval(() => setResultPage(old => (old + 1) % pages), 5_000); return () => clearInterval(id); }, [data?.mode, data?.result?.students?.length]);
  const enterFullscreen = () => { if (Platform.OS === 'web' && typeof document !== 'undefined') void document.documentElement.requestFullscreen?.(); };
  const advancePlaylist = () => {
    const len = data?.playlist?.length || 0;
    if (!len) return;
    setPlaylistIndex(old => (old + 1) % len);
  };
  const content = useMemo(() => {
    if (!data) return <ActivityIndicator size="large" color="#fff" />;
    if (data.mode === 'empty') return <Text style={s.empty}>সব display বন্ধ আছে (All displays are off)</Text>;
    if (data.mode === 'playlist') {
      const items = data.playlist || [], safeIdx = items.length ? playlistIndex % items.length : 0, item = items[safeIdx];
      if (!item) return <Text style={s.empty}>সব display বন্ধ আছে বা কোনো সক্রিয় নোটিশ নেই।</Text>;
      if (item.mode === 'routine') return <Routine routine={item.routine} date={data.date} group={item.group} tick={safeIdx} />;
      if (item.mode === 'notice') return <Notice notice={item.notices?.[0]} count={items.length} index={safeIdx} />;
      if (item.mode === 'weekly_exam') return <WeeklyExam items={item.weekly_exam_items || []} date={item.date || data.weekly_test_date || data.config?.weekly_test_date || data.date} />;
      if (item.mode === 'seating_arrangement') return <SeatingArrangement rooms={item.seating_rooms || []} title={item.seating_title || ''} tick={safeIdx} />;
      if (item.mode === 'video') return <VideoSlide key={item.video?.id || safeIdx} video={item.video} onEnded={advancePlaylist} count={items.length} index={safeIdx} />;
      if (item.mode === 'result') {
        const pages = Math.max(1, Math.ceil((item.result?.students?.length || 0) / 12));
        return <Result result={item.result} page={resultPage % pages} />;
      }
    }
    if (data.mode === 'routine') return <Routine routine={data.routine} routines={data.routines} date={data.date} group={data.config?.routine_group} tick={routineTick} />;
    if (data.mode === 'notice') return <Notice notice={(data.notices || [])[noticeIndex]} count={(data.notices || []).length} index={noticeIndex} />;
    if (data.mode === 'weekly_exam') return <WeeklyExam items={data.weekly_exam_items || []} date={data.weekly_test_date || data.config?.weekly_test_date || data.date} />;
    if (data.mode === 'seating_arrangement') return <SeatingArrangement rooms={data.seating_rooms || []} title={data.seating_title || ''} tick={playlistIndex} />;
    if (data.mode === 'video') {
      const vids = data.videos || [];
      const safeVidIdx = vids.length ? videoIndex % vids.length : 0;
      const vid = vids[safeVidIdx];
      return <VideoSlide key={vid?.id || safeVidIdx} video={vid} onEnded={() => {
        if (vids.length > 1) setVideoIndex(old => (old + 1) % vids.length);
        else void load();
      }} count={vids.length} index={safeVidIdx} />;
    }
    if (data.mode === 'result') return <Result result={data.result} page={resultPage} />;
    return <Text style={s.empty}>Display mode is not selected.</Text>;
  }, [data, noticeIndex, resultPage, routineTick, playlistIndex, videoIndex]);
  return <View style={s.page}>
    <View style={s.top}><View><Text style={s.school}>Al-Ameen Mission Academy Memari</Text></View><Text style={s.clock}>{clock}</Text><TouchableOpacity onPress={enterFullscreen} style={s.full}><Text style={s.fullText}>FULL SCREEN</Text></TouchableOpacity></View>
    <View style={s.content}>{error ? <><Text style={s.error}>{error}</Text><TouchableOpacity onPress={() => void load()} style={s.retry}><Text style={s.retryText}>RETRY</Text></TouchableOpacity></> : content}</View>
    <Text style={s.footer}>Updates automatically</Text>
  </View>;
}

function Routine({ routine, routines, date, group, tick = 0 }: any) {
  const choices = Array.isArray(routines) ? routines.filter((item: any) => item.routine) : [];
  const activeIndex = choices.length ? (tick % choices.length) : 0;
  const active = choices.length ? choices[activeIndex] : { group, routine };
  const data = active?.routine?.grid_data;
  if (!data) return <Text style={s.empty}>সব routine display বন্ধ আছে (All routines off)</Text>;
  const activeGroup = active?.group || active?.routine?.group || group;
  const isCoaching = activeGroup === 'coaching' || Boolean(data.rooms && data.times);
  const academic = !isCoaching;
  const columns = isCoaching ? (data.rooms || []) : (data.periods || []);
  const rows = isCoaching ? (data.times || []) : (data.classes || []);
  const groupTitle = isCoaching ? 'COACHING ROUTINE' : (activeGroup === 'xi_xii' ? 'CLASS XI–XII ROUTINE' : 'CLASS V–X ROUTINE');
  const cellWidth = isCoaching ? 104 : 172, firstWidth = isCoaching ? 120 : 145;
  const indicator = choices.length > 1 ? ` • (${activeIndex + 1}/${choices.length})` : '';
  const coachingTeacherName = (name?: string, id?: any) => {
    if (!name) return '—';
    if (String(id) === '129' || /samima.*(bio|botany)/i.test(name)) return 'Samima (Bio)';
    if (String(id) === '49' || /^samima/i.test(name)) return 'Samima (Eng)';
    return name;
  };
  return <View style={{ flex: 1 }}><Text style={s.modeTitle}>{groupTitle} • {String(date || '').split('-').reverse().join('-')}{indicator}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}><View style={s.table}><View style={s.tableRow}><Text style={[s.cell, s.head, s.first, { width: firstWidth }]}>{isCoaching ? 'TIME / ROOM' : 'CLASS / PERIOD'}</Text>{columns.map((col: any, i: number) => <Text key={i} style={[s.cell, s.head, { width: cellWidth }]}>{academic ? `${col[0]}\n${col[1]}` : col}</Text>)}</View>{rows.map((row: string, r: number) => <View key={row} style={s.tableRow}><Text style={[s.cell, s.first, s.rowHead, { width: firstWidth }]}>{row}</Text>{columns.map((col: any, c: number) => { const tiffin = academic && String(col[0]).toLowerCase() === 'tiffin', cell = data.cells?.[academic ? `${row}|${c}` : `${row}|${col}`] || {}; return <View key={c} style={[s.cell, Boolean(r % 2) && s.alt, tiffin && s.tiffin, { width: cellWidth }]}>{tiffin ? <Text style={s.tiffinText}>TIFFIN</Text> : isCoaching ? <><Text style={[s.subject, { fontSize: 13, lineHeight: 17 }]}>{coachingTeacherName(cell.teacher_name, cell.teacher_id)}</Text>{cell.subject ? <Text style={[s.teacher, { fontSize: 12 }]}>{cell.subject}</Text> : null}</> : <><Text style={s.subject}>{cell.subject || '—'}</Text><Text style={s.teacher}>{cell.teacher_name || ''}</Text></>}</View>; })}</View>)}</View></ScrollView></View>;
}

function Notice({ notice, count, index }: any) {
  if (!notice) return <Text style={s.empty}>কোনো active notice নেই।</Text>;
  const isPdf = Boolean(
    notice.attachment_url && (
      String(notice.attachment_url).toLowerCase().endsWith('.pdf') ||
      String(notice.attachment_url).includes('/raw/upload/') ||
      notice.file_type === 'pdf'
    )
  );
  return (
    <View style={s.notice}>
      {notice.title ? <Text style={s.noticeTitle}>{notice.title}</Text> : null}
      {notice.notice_text ? <Text style={s.noticeBody}>{notice.notice_text}</Text> : null}
      {notice.attachment_url && !String(notice.attachment_url).startsWith('terminal://') && !String(notice.attachment_url).startsWith('result://') && (
        isPdf ? (
          Platform.OS === 'web' ? (
            <iframe
              src={`${imageUrl(notice.attachment_url)}#toolbar=0&navpanes=0&scrollbar=0`}
              style={{
                width: '92vw',
                maxWidth: 1200,
                height: '74vh',
                border: 'none',
                borderRadius: 8,
                backgroundColor: '#ffffff',
                marginTop: 14,
              }}
              title={notice.title || 'Notice PDF'}
            />
          ) : (
            <Text style={s.empty}>[PDF Notice Attached]</Text>
          )
        ) : (
          <Image source={{ uri: imageUrl(notice.attachment_url) }} resizeMode="contain" style={s.noticeImage} />
        )
      )}
      <Text style={s.slide}>NOTICE {index + 1} / {count}</Text>
    </View>
  );
}

const extractYouTubeId = (rawUrl: string): string | null => {
  try {
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const u = new URL(normalized);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.replace(/^\//, '').split('/')[0] || null;
    }
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const m = u.pathname.match(/\/(embed|shorts|live)\/([^/?]+)/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
};

function VideoSlide({ video, onEnded, count = 1, index = 0 }: any) {
  const ytRef = React.useRef<any>(null);
  const ytPlayerRef = React.useRef<any>(null);
  const videoElRef = React.useRef<any>(null);
  const [muted, setMuted] = useState(false);

  const rawUrl = String(video?.url || '').trim();
  const ytId = extractYouTubeId(rawUrl);
  const isYouTube = video?.source_type === 'youtube' || Boolean(ytId);
  const isFacebook = !isYouTube && (video?.source_type === 'facebook' || /facebook\.com|fb\.watch/i.test(rawUrl));

  useEffect(() => {
    if (Platform.OS !== 'web' || !isYouTube || !ytId) return;
    let player: any = null;
    let disposed = false;
    let fallbackTimer: any = null;

    const mountPlayer = () => {
      if (disposed || !ytRef.current || !(window as any).YT?.Player) return;
      player = new (window as any).YT.Player(ytRef.current, {
        videoId: ytId,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, rel: 0, playsinline: 1, controls: 1, modestbranding: 1 },
        events: {
          onReady: (ev: any) => {
            ytPlayerRef.current = ev.target;
            try {
              ev.target.playVideo();
            } catch {}
            fallbackTimer = setTimeout(() => {
              if (disposed) return;
              try {
                const st = ev.target.getPlayerState?.();
                if (st !== 1 && st !== 3) {
                  ev.target.mute?.();
                  setMuted(true);
                  ev.target.playVideo?.();
                }
              } catch {}
            }, 1200);
          },
          onStateChange: (ev: any) => {
            if (ev?.data === 0) {
              onEnded?.();
            }
          },
          onError: () => {
            onEnded?.();
          },
        },
      });
    };

    const w = window as any;
    if (w.YT && w.YT.Player) {
      mountPlayer();
    } else {
      const prevReady = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        if (typeof prevReady === 'function') prevReady();
        mountPlayer();
      };
      if (!document.getElementById('yt-iframe-api')) {
        const tag = document.createElement('script');
        tag.id = 'yt-iframe-api';
        tag.src = 'https://www.youtube.com/iframe_api';
        document.body.appendChild(tag);
      }
    }

    return () => {
      disposed = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      ytPlayerRef.current = null;
      try { player?.destroy?.(); } catch {}
    };
  }, [isYouTube, ytId]);

  useEffect(() => {
    if (Platform.OS !== 'web' || isYouTube || isFacebook) return;
    const el = videoElRef.current as HTMLVideoElement | null;
    if (!el) return;
    el.play().catch(() => {
      el.muted = true;
      setMuted(true);
      el.play().catch(() => {});
    });
  }, [rawUrl, isYouTube, isFacebook]);

  if (!video || !rawUrl) return <Text style={s.empty}>কোনো সক্রিয় ভিডিও নেই।</Text>;

  return (
    <View style={[s.notice, { width: '100%', flex: 1 }]}>
      {video.title ? <Text style={s.noticeTitle}>{video.title}</Text> : null}
      {Platform.OS === 'web' ? (
        <View style={{ width: '92vw' as any, maxWidth: 1200, height: '72vh' as any, backgroundColor: '#000', borderRadius: 10, overflow: 'hidden', position: 'relative' }}>
          {isYouTube && ytId ? (
            <div key={ytId} ref={ytRef} style={{ width: '100%', height: '100%' }} />
          ) : isFacebook ? (
            <iframe
              src={`https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(rawUrl)}&show_text=false&autoplay=true&mute=1`}
              style={{ width: '100%', height: '100%', border: 'none', overflow: 'hidden' }}
              allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
              allowFullScreen
              title={video.title || 'Facebook Video'}
            />
          ) : (
            <video
              ref={videoElRef}
              src={rawUrl}
              controls
              autoPlay
              playsInline
              muted={muted}
              onEnded={() => onEnded?.()}
              onError={() => onEnded?.()}
              style={{ width: '100%', height: '100%', objectFit: 'contain', backgroundColor: '#000' }}
            />
          )}
          {muted && !isFacebook && (
            <TouchableOpacity
              onPress={() => {
                if (isYouTube) {
                  try { ytPlayerRef.current?.unMute?.(); } catch {}
                } else if (videoElRef.current) {
                  videoElRef.current.muted = false;
                }
                setMuted(false);
              }}
              style={{ position: 'absolute', top: 12, left: 12, backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 }}
            >
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>🔊 Click for Sound</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <Text style={s.empty}>[Video Playback Supported on Web Projector]</Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10 }}>
        <Text style={s.slide}>VIDEO {index + 1} / {count} (ভিডিও শেষ হলে পরবর্তী স্লাইডে যাবে)</Text>
        <TouchableOpacity onPress={() => onEnded?.()} style={{ backgroundColor: '#1e293b', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 }}>
          <Text style={{ color: '#cbd5e1', fontSize: 11, fontWeight: '800' }}>Skip ⏭</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

function formatExamDate(val?: string) {
  if (!val) return '';
  try {
    const raw = String(val).trim();
    if (!raw) return '';
    const d = new Date(raw.length === 10 ? raw + 'T00:00:00' : raw);
    if (!Number.isNaN(d.getTime())) {
      const dmy = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
      const dayName = new Intl.DateTimeFormat('en-IN', { weekday: 'long' }).format(d);
      return `${dmy} (${dayName})`;
    }
  } catch {}
  return String(val);
}

function SeatingArrangement({ rooms, title }: { rooms: any[]; title?: string; tick: number }) {
  if (!rooms?.length) return <Text style={s.empty}>কোনো Seating Arrangement আপলোড করা নেই।</Text>;
  const allStudents: { sl: number; reg: string; name: string; room: string }[] = [];
  for (const rm of rooms) {
    for (const st of rm.students || []) {
      allStudents.push({ sl: 0, reg: String(st.reg || ''), name: String(st.name || ''), room: String(rm.room || '') });
    }
  }
  allStudents.sort((a, b) => a.reg.localeCompare(b.reg, undefined, { numeric: true }));
  allStudents.forEach((st, idx) => { st.sl = idx + 1; });

  const numCols = 3;
  const perCol = Math.max(1, Math.ceil(allStudents.length / numCols));
  const columns = Array.from({ length: numCols }, (_, c) => allStudents.slice(c * perCol, (c + 1) * perCol)).filter(col => col.length > 0);

  return (
    <View style={s.card}>
      <Text style={{ fontSize: 26, fontWeight: '900', color: '#facc15', textAlign: 'center', marginBottom: 10 }}>
        Exam Seating Arrangement{title ? ` — ${title}` : ''} (Total: {allStudents.length})
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        {columns.map((col, cIdx) => (
          <View key={cIdx} style={{ flex: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, overflow: 'hidden', backgroundColor: '#fff' }}>
            <View style={{ flexDirection: 'row', backgroundColor: '#1e3a8a', paddingVertical: 5, paddingHorizontal: 6 }}>
              <Text style={{ width: 28, fontSize: 13, fontWeight: '900', color: '#fff', textAlign: 'center' }}>Sl</Text>
              <Text style={{ width: 62, fontSize: 13, fontWeight: '900', color: '#fff', textAlign: 'center' }}>Reg</Text>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: '900', color: '#fff' }}>Name</Text>
              <Text style={{ width: 52, fontSize: 13, fontWeight: '900', color: '#fff', textAlign: 'center' }}>Room</Text>
            </View>
            {col.map((st, idx) => (
              <View key={`${st.reg}-${idx}`} style={{ flexDirection: 'row', backgroundColor: idx % 2 === 0 ? '#fdf2f8' : '#fff', borderBottomWidth: 1, borderColor: '#e2e8f0', paddingVertical: 3, paddingHorizontal: 6 }}>
                <Text style={{ width: 28, fontSize: 13, textAlign: 'center', fontWeight: '700', color: '#334155' }}>{st.sl}</Text>
                <Text style={{ width: 62, fontSize: 13, textAlign: 'center', fontWeight: '900', color: '#0f172a' }}>{st.reg}</Text>
                <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: '#0f172a' }} numberOfLines={1}>{st.name}</Text>
                <Text style={{ width: 52, fontSize: 13, textAlign: 'center', fontWeight: '900', color: '#15803d' }}>{st.room}</Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

function WeeklyExam({ items, date }: any) {
  const formattedDate = formatExamDate(date);
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.modeTitle}>
        WEEKLY TEST {formattedDate ? `• DATE: ${formattedDate.toUpperCase()} ` : ''}• CLASS-WISE EXAM &amp; SYLLABUS
      </Text>
      {Boolean(formattedDate) && (
        <View style={{ alignItems: 'center', marginBottom: 14 }}>
          <View style={s.examDateBanner}>
            <Text style={s.examDateText}>EXAM DATE: {formattedDate.toUpperCase()}</Text>
          </View>
        </View>
      )}
      <ScrollView contentContainerStyle={s.examGrid}>
        {items.length ? (
          items.map((item: any, i: number) => (
            <View key={i} style={s.examCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={s.examClass}>CLASS {item.class_name}</Text>
                {Boolean(item.full_marks) && (
                  <View style={s.marksBadge}>
                    <Text style={s.marksText}>Full Marks: {item.full_marks}</Text>
                  </View>
                )}
              </View>
              <Text style={s.examSubject}>{item.subject}</Text>
              <Text style={s.examTime}>সময়: {item.time}</Text>
              {Boolean(item.syllabus) && (
                <Text style={s.examSyllabus}>Syllabus: {item.syllabus}</Text>
              )}
            </View>
          ))
        ) : (
          <Text style={s.empty}>কোনো weekly test schedule দেওয়া হয়নি।</Text>
        )}
      </ScrollView>
    </View>
  );
}

function Result({ result, page }: any) {
  if (!result) return <Text style={s.empty}>Result নির্বাচন করা হয়নি বা এটি আর published নেই।</Text>;
  const pageSize = 12, students = result.students || [], pages = Math.max(1, Math.ceil(students.length / pageSize)), start = (page % pages) * pageSize, part = students.slice(start, start + pageSize), total = (student: any) => (result.subjects || []).reduce((sum: number, subject: any) => sum + (Number.parseFloat(String(student.marks?.[subject.id])) || 0), 0);
  return <View style={{ flex: 1 }}><Text style={s.modeTitle}>{result.exam.exam_name} • CLASS {result.exam.class_name} COMPLETE RESULT</Text><View style={s.resultTable}><View style={s.tableRow}><Text style={[s.resultCell, s.resultHead, { width: 48 }]}>SL</Text><Text style={[s.resultCell, s.resultHead, { width: 72 }]}>ROLL</Text><Text style={[s.resultCell, s.resultHead, { width: 104 }]}>REG. NO.</Text><Text style={[s.resultCell, s.resultHead, { width: 220 }]}>STUDENT NAME</Text>{(result.subjects || []).map((subject: any) => <Text key={subject.id} style={[s.resultCell, s.resultHead, { width: 95 }]}>{subject.subject_name} [{subject.full_marks}]</Text>)}<Text style={[s.resultCell, s.resultHead, { width: 110 }]}>TOTAL OBTAINED</Text></View>{part.map((student: any, index: number) => <View key={student.registration_no || index} style={s.tableRow}><Text style={[s.resultCell, { width: 48 }]}>{start + index + 1}</Text><Text style={[s.resultCell, { width: 72 }]}>{student.roll_no || '-'}</Text><Text style={[s.resultCell, { width: 104 }]}>{student.registration_no}</Text><Text style={[s.resultCell, { width: 220, textAlign: 'left' }]}>{student.student_name}</Text>{(result.subjects || []).map((subject: any) => <Text key={subject.id} style={[s.resultCell, { width: 95 }]}>{student.marks?.[subject.id] ?? 'Absent'}</Text>)}<Text style={[s.resultCell, { width: 110, fontWeight: '900' }]}>{total(student).toFixed(1).replace(/\.0$/, '')}</Text></View>)}</View><Text style={s.pageText}>RESULT PAGE {page % pages + 1} / {pages}</Text></View>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#071a33', padding: 18 }, top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 2, borderColor: '#d7ad3b', paddingBottom: 12, gap: 12 }, school: { color: '#fff', fontSize: 27, fontWeight: '900' }, subtitle: { color: '#f9d56d', fontSize: 14, fontWeight: '800', letterSpacing: 2 }, clock: { color: '#fff', fontSize: 18, fontWeight: '700', textAlign: 'right' }, full: { backgroundColor: '#f9d56d', padding: 10, borderRadius: 6 }, fullText: { color: '#14233a', fontWeight: '900' }, content: { flex: 1, paddingTop: 16 }, footer: { color: '#9fb4cc', textAlign: 'center', paddingTop: 10 }, modeTitle: { color: '#f9d56d', fontSize: 25, fontWeight: '900', textAlign: 'center', marginBottom: 14 }, empty: { color: '#fff', fontSize: 25, textAlign: 'center', marginTop: 80 }, error: { color: '#fecaca', fontSize: 20, textAlign: 'center', marginTop: 80 }, retry: { alignSelf: 'center', backgroundColor: '#f9d56d', padding: 12, borderRadius: 6, marginTop: 16 }, retryText: { fontWeight: '900' }, table: { borderWidth: 1, borderColor: '#7186a0', alignSelf: 'flex-start', backgroundColor: '#fff' }, tableRow: { flexDirection: 'row' }, cell: { width: 172, minHeight: 78, borderRightWidth: 1, borderBottomWidth: 1, borderColor: '#9eb0c5', justifyContent: 'center', alignItems: 'center', padding: 6, color: '#0b2340', fontSize: 16 }, first: { width: 145 }, head: { backgroundColor: '#bfd8ee', color: '#102a45', fontWeight: '900', textAlign: 'center' }, rowHead: { backgroundColor: '#dbeaf7', fontWeight: '900', fontSize: 19 }, alt: { backgroundColor: '#f0f7fc' }, tiffin: { backgroundColor: '#ffefae' }, tiffinText: { color: '#8a5d00', fontWeight: '900' }, subject: { color: '#0b2340', fontWeight: '900', textAlign: 'center', fontSize: 16 }, teacher: { color: '#174f75', fontWeight: '700', textAlign: 'center', marginTop: 4 }, notice: { flex: 1, alignItems: 'center', paddingHorizontal: '8%' }, noticeTitle: { color: '#fff', fontSize: 40, fontWeight: '900', textAlign: 'center', marginTop: 18 }, noticeBody: { color: '#e4edf7', fontSize: 27, lineHeight: 40, textAlign: 'center', marginTop: 24 }, noticeImage: { width: '80%', height: 350, marginTop: 18 }, slide: { color: '#f9d56d', fontWeight: '800', marginTop: 15, fontSize: 16 }, examGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, justifyContent: 'center', padding: 8 }, examCard: { width: 360, minHeight: 225, backgroundColor: '#fff', borderRadius: 12, borderLeftWidth: 9, borderLeftColor: '#f9d56d', padding: 20 }, marksBadge: { backgroundColor: '#174f75', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 }, marksText: { color: '#fff', fontWeight: '900', fontSize: 14 }, examClass: { color: '#174f75', fontSize: 23, fontWeight: '900' }, examSubject: { color: '#102a45', fontSize: 29, fontWeight: '900', marginTop: 12 }, examTime: { color: '#b45309', fontSize: 21, fontWeight: '900', marginTop: 12 }, examSyllabus: { color: '#243b53', fontSize: 18, lineHeight: 26, marginTop: 13 }, resultTable: { borderWidth: 1, borderColor: '#8ba0b5', backgroundColor: '#fff' }, resultCell: { width: 125, minHeight: 47, borderRightWidth: 1, borderBottomWidth: 1, borderColor: '#aebdcb', color: '#112b45', fontSize: 15, textAlign: 'center', padding: 7, textAlignVertical: 'center' }, resultHead: { backgroundColor: '#bfd8ee', fontWeight: '900', color: '#102a45' }, pageText: { color: '#f9d56d', fontSize: 17, fontWeight: '900', textAlign: 'center', marginTop: 12 },
  examDateBanner: { backgroundColor: '#f9d56d', paddingHorizontal: 22, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#e5b83b', alignSelf: 'center' },
  examDateText: { color: '#071a33', fontSize: 20, fontWeight: '900', letterSpacing: 1 },
});
