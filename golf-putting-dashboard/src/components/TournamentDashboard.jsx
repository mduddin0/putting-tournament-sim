import React, { useEffect, useRef, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import tournamentResults from "../data/tournament_results.json" with { type: "json" };
import roundsSummary from "../data/rounds_summary.json" with { type: "json" };

function computeLeaderboard(results) {
  const byPlayer = {};
  results.forEach((r) => {
    const name = r.Player;
    const val = Number(r["Avg Putts/Hole"]);
    if (!byPlayer[name]) byPlayer[name] = { name, total: 0, count: 0 };
    byPlayer[name].total += val;
    byPlayer[name].count += 1;
  });
  const rows = Object.values(byPlayer).map((p) => ({
    Player: p.name,
    AvgPutts: +(p.total / p.count).toFixed(3),
  }));
  rows.sort((a, b) => a.AvgPutts - b.AvgPutts);
  return rows;
}

function buildChartData(results) {
  // want array of { Round: 1, 'Max Homa': 1.9, 'Rory McIlroy': 1.8, ... }
  const rounds = {};
  results.forEach((r) => {
    const round = Number(r.Round);
    if (!rounds[round]) rounds[round] = { Round: round };
    rounds[round][r.Player] = Number(r["Avg Putts/Hole"]);
  });
  return Object.keys(rounds)
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => rounds[k]);
}

export default function TournamentDashboard() {
  // live data state (starts from the static tournament results)
  const [liveData, setLiveData] = useState(() => JSON.parse(JSON.stringify(tournamentResults)));
  const [isRunning, setIsRunning] = useState(false);
  const [simState, setSimState] = useState("idle"); // 'idle' | 'running' | 'paused' | 'reset'
  const intervalRef = useRef(null);
  const originalRef = useRef(JSON.parse(JSON.stringify(tournamentResults)));

  const leaderboard = computeLeaderboard(liveData);
  const chartData = buildChartData(liveData);
  const players = leaderboard.map((r) => r.Player);
  const champion = leaderboard.length ? leaderboard[0].Player : null;

  const [rowStatus, setRowStatus] = useState({}); // { playerName: 'rank-up' | 'rank-down' }
  const prevOrderRef = useRef([]);
  // keep previous full leaderboard for commentary comparisons
  const prevLeaderboardRef = useRef([]);
  const timeoutsRef = useRef([]);
  // commentary state
  const commentaryLines = [
    "Rory McIlroy just drained a long 30-footer!",
    "Tiger Woods saves par under pressure.",
    "Amateur golfer pulls ahead by one stroke!",
    "Wind picks up — putting just got tougher.",
    "Crowd erupts after a clutch finish!",
  ];
  const [currentCommentary, setCurrentCommentary] = useState("");
  // currentCommentary will be an object: { text: string, tone: 'positive'|'negative'|'neutral' }
  const [currentCommentaryObj, setCurrentCommentaryObj] = useState({ text: "", tone: "neutral" });
  const [commentaryVisible, setCommentaryVisible] = useState(false);
  const commentaryTimerRef = useRef(null);
  const runTimerRef = useRef(null);
  const worstWeatherRef = useRef(1.0);
  const [showIntro, setShowIntro] = useState(true);
  const introTimerRef = useRef(null);
  const [showRecap, setShowRecap] = useState(false);
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [overlayData, setOverlayData] = useState(null);

  // weather state
  const [weatherState, setWeatherState] = useState({ condition: "Sunny", modifier: 1.0 });
  const weatherRef = useRef(weatherState);
  const weatherTimerRef = useRef(null);
  const [weatherFlash, setWeatherFlash] = useState(false);

  // keep ref in sync whenever weatherState changes and track worst seen
  useEffect(() => {
    weatherRef.current = weatherState;
    worstWeatherRef.current = Math.max(worstWeatherRef.current || 1.0, weatherState.modifier || 1.0);
  }, [weatherState]);

  // intro banner hide after 3s
  useEffect(() => {
    introTimerRef.current = setTimeout(() => setShowIntro(false), 3000);
    return () => {
      if (introTimerRef.current) clearTimeout(introTimerRef.current);
      introTimerRef.current = null;
    };
  }, []);

  useEffect(() => {
    // Compare previous order to current leaderboard to detect rank changes
    const prevOrder = prevOrderRef.current || [];
    const currentOrder = leaderboard.map((r) => r.Player);
    const changes = {};

    currentOrder.forEach((player, idx) => {
      const prevIdx = prevOrder.indexOf(player);
      if (prevIdx === -1) return; // new player or first render
      if (prevIdx > idx) {
        // moved up (improved rank)
        changes[player] = "rank-up";
      } else if (prevIdx < idx) {
        // moved down (worse rank)
        changes[player] = "rank-down";
      }
    });

  if (Object.keys(changes).length) {
      // apply changes and schedule clearing
      setRowStatus((s) => ({ ...s, ...changes }));

      // clear any previous timeouts
      timeoutsRef.current.forEach((t) => clearTimeout(t));
      timeoutsRef.current = [];

      Object.keys(changes).forEach((player) => {
        const t = setTimeout(() => {
          setRowStatus((s) => {
            const copy = { ...s };
            delete copy[player];
            return copy;
          });
        }, 1200);
        timeoutsRef.current.push(t);
      });
    }

    // store current order for next comparison
    prevOrderRef.current = currentOrder;

    // generate dynamic commentary based on leaderboard movement
    try {
      const prevLb = prevLeaderboardRef.current && prevLeaderboardRef.current.length ? prevLeaderboardRef.current : null;
      const newLine = generateCommentary(leaderboard, prevLb);
      if (newLine) {
        // set as object and show briefly
        setCurrentCommentaryObj(newLine);
        setCurrentCommentary(newLine.text);
        setCommentaryVisible(true);
        // auto-hide after a short duration
        if (commentaryTimerRef.current) clearTimeout(commentaryTimerRef.current);
        commentaryTimerRef.current = setTimeout(() => {
          setCommentaryVisible(false);
          commentaryTimerRef.current = null;
        }, 4200);
      }
    } catch (e) {
      // safe noop on commentary errors
      // console.error(e);
    }

    // store current leaderboard for next tick
    prevLeaderboardRef.current = leaderboard.map((r) => ({ ...r }));

    return () => {
      timeoutsRef.current.forEach((t) => clearTimeout(t));
      timeoutsRef.current = [];
    };
  }, [leaderboard]);

  // helper to pick a random item
  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  // Play a short sound (assets expected under public/ or /assets)
  function playSound(src, volume = 0.35) {
    try {
      const audio = new Audio(src);
      audio.volume = volume;
      // play and ignore any promise rejection (autoplay policies)
      audio.play().catch(() => {});
      // stop after 1.5s in case long clip
      setTimeout(() => {
        try { audio.pause(); audio.currentTime = 0; } catch (e) { }
      }, 1500);
    } catch (e) {
      // fail silently if audio not available
    }
  }

  // compute and display final overlay summary
  function computeOverlayData() {
    const finalLb = leaderboard;
    const originalLb = computeLeaderboard(originalRef.current);
    const prevIdx = {};
    originalLb.forEach((r, i) => (prevIdx[r.Player] = i));
    const currIdx = {};
    finalLb.forEach((r, i) => (currIdx[r.Player] = i));

    // biggest mover (compare original -> final)
    let biggest = { player: null, delta: 0, dir: 0 };
    Object.keys(currIdx).forEach((p) => {
      if (prevIdx[p] === undefined) return;
      const delta = prevIdx[p] - currIdx[p]; // positive means moved up
      if (Math.abs(delta) > Math.abs(biggest.delta)) {
        biggest = { player: p, delta, dir: delta > 0 ? 'up' : delta < 0 ? 'down' : 'none' };
      }
    });

    const championName = finalLb[0] ? finalLb[0].Player : null;
    const bestPerformer = championName;
    const biggestMoverText = biggest.player
      ? `${biggest.player} ${biggest.dir === 'up' ? 'moved up' : biggest.dir === 'down' ? 'fell' : 'stayed'} ${Math.abs(biggest.delta)} spot${Math.abs(biggest.delta) === 1 ? '' : 's'}.`
      : 'No notable movers.';

    // toughest condition summary from worstWeatherRef
    const worstMod = worstWeatherRef.current || 1.0;
    let toughest = 'Sunny skies';
    if (worstMod >= 1.06) toughest = 'Rainy / slick greens';
    else if (worstMod >= 1.03) toughest = 'Windy conditions';

    return {
      champion: championName,
      bestPerformer,
      biggestMoverText,
      toughest,
    };
  }

  function showFinalOverlay() {
    const data = computeOverlayData();
    setOverlayData(data);
    setOverlayVisible(true);
    setShowRecap(true);
  }

  // generateCommentary: compare current and previous leaderboards and return { text, tone }
  function generateCommentary(currentLb, prevLb) {
    // require both leaderboards to compare
    if (!prevLb || !prevLb.length) return null;

    const prevIndex = {};
    prevLb.forEach((r, i) => (prevIndex[r.Player] = i));
    const currIndex = {};
    currentLb.forEach((r, i) => (currIndex[r.Player] = i));

    // detect leader change
    const prevLeader = prevLb[0] && prevLb[0].Player;
    const currLeader = currentLb[0] && currentLb[0].Player;
    if (prevLeader && currLeader && prevLeader !== currLeader) {
      // play subtle chime for new leader (public asset expected at /assets/chime.mp3)
      try { playSound('/assets/chime.mp3', 0.35); } catch (e) {}
      return { text: `New leader! ${currLeader} takes the top spot 🥇`, tone: "positive" };
    }

    const movedUp = [];
    const movedDown = [];
    currentLb.forEach((r) => {
      const p = r.Player;
      if (prevIndex[p] === undefined) return;
      const prevI = prevIndex[p];
      const currI = currIndex[p];
      if (currI < prevI) movedUp.push({ player: p, from: prevI, to: currI });
      else if (currI > prevI) movedDown.push({ player: p, from: prevI, to: currI });
    });

    if (movedUp.length) {
      const pick = pickRandom(movedUp);
      return { text: `${pick.player} climbs the leaderboard after a clutch putt! 🎯`, tone: "positive" };
    }

    if (movedDown.length) {
      const pick = pickRandom(movedDown);
      return { text: `${pick.player} struggles on the greens, falls back a spot. 😬`, tone: "negative" };
    }

    // occasional neutral flavor
    if (Math.random() < 0.15) {
      const neutrals = [
        "Light drizzle — players are staying cautious.",
        "Tension builds on the 18th green.",
        "Crowd murmurs as the putt rolls...",
      ];
      return { text: pickRandom(neutrals), tone: "neutral" };
    }

    return null;
  }

  useEffect(() => {
    // cleanup interval on unmount
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (commentaryTimerRef.current) {
        clearTimeout(commentaryTimerRef.current);
        commentaryTimerRef.current = null;
      }
      if (weatherTimerRef.current) {
        clearTimeout(weatherTimerRef.current);
        weatherTimerRef.current = null;
      }
    };
  }, []);

  // helpers for simulation
  function clamp(v, min = 1.5, max = 2.3) {
    return Math.min(max, Math.max(min, v));
  }

  function startSimulation() {
    if (isRunning) return;
    setIsRunning(true);
    setSimState("running");
    // hide any recap overlay when restarting
    setShowRecap(false);
    setOverlayVisible(false);
    // clear any previous auto-stop timer
    if (runTimerRef.current) {
      clearTimeout(runTimerRef.current);
      runTimerRef.current = null;
    }
    // auto-stop after 60s and show overlay
    runTimerRef.current = setTimeout(() => {
      pauseSimulation();
    }, 60000);

    // tick every 2 seconds
    intervalRef.current = setInterval(() => {
      setLiveData((prev) => {
        // compute per-player delta and apply to all rows for that player
        const playersSet = Array.from(new Set(prev.map((r) => r.Player)));
        const deltas = {};
        playersSet.forEach((p) => {
          const magnitude = Math.random() * (0.06 - 0.03) + 0.03; // 0.03 - 0.06
          const sign = Math.random() < 0.5 ? -1 : 1;
          deltas[p] = sign * magnitude;
        });

        const modifier = weatherRef.current?.modifier ?? 1.0;
        const next = prev.map((row) => {
          const cur = Number(row["Avg Putts/Hole"]);
          const delta = deltas[row.Player] || 0;
          // apply weather modifier to the new value, then clamp
          const nextVal = clamp((cur + delta) * modifier, 1.5, 2.3);
          return { ...row, ["Avg Putts/Hole"]: +nextVal.toFixed(3) };
        });
        return next;
      });
    }, 2000);
  }

  function pauseSimulation() {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsRunning(false);
    setSimState("paused");
    // clear auto-stop timer
    if (runTimerRef.current) {
      clearTimeout(runTimerRef.current);
      runTimerRef.current = null;
    }
    // show final recap overlay
    showFinalOverlay();
  }

  function resetSimulation() {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsRunning(false);
    // restore original data
    setLiveData(JSON.parse(JSON.stringify(originalRef.current)));
    // reset previous order so no transient animations persist
    prevOrderRef.current = [];
    // reset commentary
    if (commentaryTimerRef.current) {
      clearTimeout(commentaryTimerRef.current);
      commentaryTimerRef.current = null;
    }
    setCurrentCommentary("");
  setCurrentCommentaryObj({ text: "", tone: "neutral" });
    setCommentaryVisible(false);
    // hide live indicator on reset
    setSimState("reset");
    // reset weather to Sunny and restart weather rotation
    if (weatherTimerRef.current) {
      clearTimeout(weatherTimerRef.current);
      weatherTimerRef.current = null;
    }
    setWeatherState({ condition: "Sunny", modifier: 1.0 });
    // restart scheduler
    scheduleWeatherChange();
    // hide overlay and reset worst-weather and run timer
    setOverlayVisible(false);
    setOverlayData(null);
    setShowRecap(false);
    worstWeatherRef.current = 1.0;
    if (runTimerRef.current) {
      clearTimeout(runTimerRef.current);
      runTimerRef.current = null;
    }
  }

  // commentary scheduler: picks a new line every 3-5s while visible
  function scheduleCommentary() {
    // clear any existing timer
    if (commentaryTimerRef.current) {
      clearTimeout(commentaryTimerRef.current);
      commentaryTimerRef.current = null;
    }

    // hide current, then after short fade-out pick a new line and show it
    setCommentaryVisible(false);
    commentaryTimerRef.current = setTimeout(() => {
      // choose a new line different from current when possible
      const choices = commentaryLines.filter((l) => l !== currentCommentary);
  const pick = choices.length ? choices[Math.floor(Math.random() * choices.length)] : commentaryLines[Math.floor(Math.random() * commentaryLines.length)];
  setCurrentCommentaryObj({ text: pick, tone: "neutral" });
  setCurrentCommentary(pick);
      setCommentaryVisible(true);

      // schedule next change in 3-5s
      const delay = 3000 + Math.floor(Math.random() * 2000); // 3000-5000ms
      commentaryTimerRef.current = setTimeout(() => {
        scheduleCommentary();
      }, delay);
    }, 250); // short fade-out before swapping
  }

  // tie commentary to isRunning: start/stop
  useEffect(() => {
    if (isRunning) {
      // start immediately
      scheduleCommentary();
    } else {
      // stop and clear
      if (commentaryTimerRef.current) {
        clearTimeout(commentaryTimerRef.current);
        commentaryTimerRef.current = null;
      }
      setCommentaryVisible(false);
    }
    // cleanup on effect re-run
    return () => {
      if (commentaryTimerRef.current) {
        clearTimeout(commentaryTimerRef.current);
        commentaryTimerRef.current = null;
      }
    };
  }, [isRunning]);

  // Weather scheduler: rotate weather every 20-30s
  function scheduleWeatherChange() {
    if (weatherTimerRef.current) {
      clearTimeout(weatherTimerRef.current);
      weatherTimerRef.current = null;
    }

    const delay = 20000 + Math.floor(Math.random() * 10000); // 20-30s
    weatherTimerRef.current = setTimeout(() => {
      const choices = [
        { condition: "Sunny", modifier: 1.0, icon: "☀️", desc: "sunny skies" },
        { condition: "Windy", modifier: 1.03, icon: "🌬️", desc: "a gusty wind" },
        { condition: "Rainy", modifier: 1.06, icon: "🌧️", desc: "light rain" },
      ];
      // pick a different weather than current when possible
      const others = choices.filter((c) => c.condition !== weatherRef.current.condition);
      const pick = others.length ? others[Math.floor(Math.random() * others.length)] : choices[Math.floor(Math.random() * choices.length)];

  setWeatherState({ condition: pick.condition, modifier: pick.modifier });
      // flash banner
      setWeatherFlash(true);
      setTimeout(() => setWeatherFlash(false), 3000);

      // add a commentary line about the weather change
  const weatherText = `Weather shift: ${pick.desc} moves in.`;
  setCurrentCommentaryObj({ text: weatherText, tone: "neutral" });
  setCurrentCommentary(weatherText);
      setCommentaryVisible(true);
      // hide commentary after a short period if simulation isn't running to avoid overwriting
      setTimeout(() => {
        setCommentaryVisible(false);
      }, 4500);

      // play weather sound (assets expected at /assets/rain.mp3 and /assets/wind.mp3)
      try {
        if (pick.condition === 'Rainy') playSound('/assets/rain.mp3', 0.35);
        else if (pick.condition === 'Windy') playSound('/assets/wind.mp3', 0.35);
      } catch (e) {}

      // schedule next change
      scheduleWeatherChange();
    }, delay);
  }

  // start weather rotation on mount
  useEffect(() => {
    scheduleWeatherChange();
    return () => {
      if (weatherTimerRef.current) {
        clearTimeout(weatherTimerRef.current);
        weatherTimerRef.current = null;
      }
    };
  }, []);
  return (
    <div className="min-h-screen bg-gradient-to-b from-green-100 via-green-300 to-emerald-500 flex justify-center items-start py-10">
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 flex flex-col gap-6">
        {/* Intro banner that fades down on load */}
        {showIntro && (
          <div className="mx-auto w-full max-w-3xl rounded-2xl overflow-hidden animate-fadeDown">
            <div className="bg-emerald-800 text-white py-3 text-xl font-semibold text-center">
              🏌️‍♂️ Welcome to the Putting Tournament LIVE!
            </div>
          </div>
        )}
        <div className="bg-white/95 shadow-2xl rounded-2xl border border-emerald-800 p-6">
          <header
            className="relative overflow-hidden live-banner bg-emerald-800 text-white text-2xl sm:text-3xl font-bold text-center py-3 rounded-t-2xl shadow-md flex justify-center items-center gap-2"
            style={{ textShadow: '0 0 6px rgba(255,255,255,0.4)' }}
          >
            <span>🏆</span>
            <span>Putting Tournament Leaderboard</span>
            {simState === 'running' && (
              <span className="text-red-500 glow-red text-sm ml-2 font-semibold animate-pulse transition-all">● LIVE</span>
            )}
            {simState === 'paused' && (
              <span className="text-gray-300 text-sm ml-2 font-semibold transition-all">● Paused</span>
            )}
          </header>

          {/* Weather banner placed below header */}
          <div className="flex justify-center">
            <div className={`weather-transition text-center text-sm font-medium text-emerald-900 mb-2 px-3 py-1 rounded-md ${weatherFlash ? 'ring-2 ring-emerald-300' : ''} ${weatherState.condition === 'Sunny' ? 'bg-yellow-100' : weatherState.condition === 'Windy' ? 'bg-sky-100' : 'bg-blue-100'}`}>
              <div className="inline-flex items-center gap-2">
                <span className="text-base">
                  {weatherState.condition === 'Sunny' && '☀️'}
                  {weatherState.condition === 'Windy' && '🌬️'}
                  {weatherState.condition === 'Rainy' && '🌧️'}
                </span>
                <span className="ml-2">Current Weather: {weatherState.condition}</span>
              </div>
            </div>
          </div>

          <div className="p-4">
            <main className="flex flex-col md:flex-row gap-6">
              <section className="flex-1">
                <div className="rounded-xl overflow-hidden border border-emerald-200 bg-white fade-in">
                  <div className="p-3">
                    <h2 className="text-lg font-semibold text-gray-800 mb-2">Leaderboard</h2>
                    <div className="w-full overflow-x-auto">
                      <table className="border-collapse w-full text-center text-sm sm:text-base">
                        <thead>
                          <tr className="bg-emerald-700 text-white uppercase text-sm font-semibold">
                            <th className="py-3 px-3">Rank</th>
                            <th className="py-3 px-3">Player</th>
                            <th className="py-3 px-3">Avg Putts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leaderboard.map((row, idx) => {
                            const isLeader = row.Player === champion;
                            const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : null;
                            const scoreClass = row.AvgPutts < 1.8 ? 'text-red-600' : 'text-gray-700';
                            return (
                              <tr
                                key={row.Player}
                                className={`even:bg-green-50 odd:bg-white hover:bg-emerald-50 hover:scale-[1.005] transition-transform duration-200 ease-in-out border-b border-gray-200 ${idx === 0 ? 'leader-glow' : ''} ${rowStatus[row.Player] || ''}`}
                              >
                                <td className="py-3 px-3 font-bold text-gray-800">{idx + 1}</td>
                                <td className="py-3 px-3 text-gray-900 flex items-center gap-2 justify-center sm:justify-start">
                                  <span className={`text-sm sm:text-base font-medium ${idx < 3 ? 'text-red-600' : ''} text-center sm:text-left`}>{row.Player}</span>
                                  {medal && <span className="text-lg">{medal}</span>}
                                  {isLeader && <span className="text-yellow-400 text-lg">👑</span>}
                                </td>
                                <td className={`py-3 px-3 font-semibold ${scoreClass}`}>{row.AvgPutts}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </section>

              <section className="flex-1 mt-6 md:mt-0 w-full overflow-x-auto">
                <div className="bg-white/90 border border-emerald-700 shadow-lg rounded-xl p-4 w-full">
                  <h2 className="text-lg font-semibold text-emerald-800 mb-2 text-center">Round Performance</h2>
                  <div className="w-full">
                    <ResponsiveContainer width="100%" height={260}>
                      <LineChart data={chartData}>
                        <XAxis dataKey="Round" />
                        <YAxis domain={[1, 2.5]} />
                        <Tooltip />
                        <Legend verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                        {players.map((p, i) => (
                          <Line
                            key={p}
                            type="monotone"
                            dataKey={p}
                            stroke={['#0f766e', '#16a34a', '#f59e0b', '#ef4444', '#6d28d9'][i % 5]}
                            strokeWidth={2}
                            dot={{ r: 3 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex justify-center mt-4 space-x-2">
                    <button
                      onClick={startSimulation}
                      disabled={simState === 'running'}
                      className={`${simState === 'running' ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'} text-white font-semibold px-4 py-2 rounded-xl shadow-md m-1 transition-all`}
                    >
                      ▶️ Start
                    </button>
                    <button
                      onClick={pauseSimulation}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-xl shadow-md m-1 transition-all"
                    >
                      ⏸️ Pause
                    </button>
                    <button
                      onClick={resetSimulation}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-xl shadow-md m-1 transition-all"
                    >
                      🔄 Reset
                    </button>
                  </div>
                  <p className="text-center text-sm text-gray-500 mt-1">Live Simulation Mode — React + Tailwind</p>
                  <div className="mt-3 text-sm text-gray-600 text-center">Compact legend below chart. Hover lines to inspect points.</div>
                  <div className={`text-center font-medium mt-3 transition-opacity duration-700 ${commentaryVisible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'} ${currentCommentaryObj.tone === 'positive' ? 'text-emerald-700' : currentCommentaryObj.tone === 'negative' ? 'text-rose-700' : 'text-gray-700 italic'}`}>
                    <span className="mr-2">{currentCommentaryObj.tone === 'positive' ? '🎯' : currentCommentaryObj.tone === 'negative' ? '�' : '🌥️'}</span>
                    {currentCommentaryObj.text || currentCommentary}
                  </div>
                </div>
              </section>
            </main>

            <footer className="w-full text-center mt-4 text-sm text-gray-600 opacity-80 italic">Golf Simulation — Powered by Python × React</footer>
          </div>
        </div>
      </main>
      {/* Recap overlay shown when simulation stops (manual pause or auto-stop) */}
      {(overlayVisible || showRecap) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="bg-emerald-900/90 text-white rounded-2xl p-8 shadow-2xl text-center fade-in max-w-xl mx-4">
            <h2 className="text-2xl font-bold mb-2">🏁 Final Leaderboard</h2>
            <p className="text-lg mb-4">🥇 Champion: <span className="font-semibold">{(overlayData && overlayData.champion) || champion}</span></p>

            <div className="mb-4">
              <h3 className="text-lg underline mb-2">Top 3</h3>
              <ol className="list-decimal list-inside space-y-1 text-white/95">
                {leaderboard.slice(0, 3).map((p, i) => (
                  <li key={p.Player} className="font-medium">{p.Player} — Avg Putts: {p.AvgPutts}</li>
                ))}
              </ol>
            </div>

            <p className="mb-2">📈 {overlayData ? overlayData.biggestMoverText : ''}</p>
            <p className="mb-6">🌦️ Toughest Condition: <span className="font-semibold">{(overlayData && overlayData.toughest) || 'Sunny skies'}</span></p>

            <div className="flex justify-center gap-3">
              <button
                onClick={() => {
                  resetSimulation();
                  setShowRecap(false);
                }}
                className="bg-white text-emerald-800 font-semibold px-4 py-2 rounded-xl shadow-md hover:bg-gray-100 transition"
              >
                🔁 Restart Tournament
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
