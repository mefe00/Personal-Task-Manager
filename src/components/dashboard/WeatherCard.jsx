import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import {
  Loader2,
  MapPin,
  Sun,
  Moon,
  Cloud,
  CloudSun,
  CloudMoon,
  CloudRain,
  CloudDrizzle,
  CloudSnow,
  CloudLightning,
  CloudFog,
  HelpCircle,
  AlertTriangle,
  Droplets,
  Wind,
} from 'lucide-react'

// Maps Open-Meteo WMO weather codes to a label + icon (night variants where
// the sky is visible).
const WMO = {
  0: { label: 'Clear sky', icon: Sun, night: Moon },
  1: { label: 'Mainly clear', icon: Sun, night: Moon },
  2: { label: 'Partly cloudy', icon: CloudSun, night: CloudMoon },
  3: { label: 'Overcast', icon: Cloud },
  45: { label: 'Fog', icon: CloudFog },
  48: { label: 'Rime fog', icon: CloudFog },
  51: { label: 'Light drizzle', icon: CloudDrizzle },
  53: { label: 'Drizzle', icon: CloudDrizzle },
  55: { label: 'Dense drizzle', icon: CloudDrizzle },
  56: { label: 'Freezing drizzle', icon: CloudDrizzle },
  57: { label: 'Freezing drizzle', icon: CloudDrizzle },
  61: { label: 'Light rain', icon: CloudRain },
  63: { label: 'Rain', icon: CloudRain },
  65: { label: 'Heavy rain', icon: CloudRain },
  66: { label: 'Freezing rain', icon: CloudRain },
  67: { label: 'Freezing rain', icon: CloudRain },
  71: { label: 'Light snow', icon: CloudSnow },
  73: { label: 'Snow', icon: CloudSnow },
  75: { label: 'Heavy snow', icon: CloudSnow },
  77: { label: 'Snow grains', icon: CloudSnow },
  80: { label: 'Light showers', icon: CloudRain },
  81: { label: 'Showers', icon: CloudRain },
  82: { label: 'Violent showers', icon: CloudLightning },
  85: { label: 'Snow showers', icon: CloudSnow },
  86: { label: 'Snow showers', icon: CloudSnow },
  95: { label: 'Thunderstorm', icon: CloudLightning },
  96: { label: 'Thunderstorm with hail', icon: CloudLightning },
  99: { label: 'Thunderstorm with hail', icon: CloudLightning },
}

const conditionFor = (code, isDay = true) => {
  const entry = WMO[code]
  if (!entry) return { label: 'Current conditions', icon: HelpCircle }
  return { label: entry.label, icon: !isDay && entry.night ? entry.night : entry.icon }
}

const dayName = (iso, index) =>
  index === 0 ? 'Today' : new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })

function Message({ icon: Icon, children }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center text-slate-500 dark:text-slate-400">
      <Icon className={Icon === Loader2 ? 'w-6 h-6 animate-spin' : 'w-6 h-6'} />
      <span className="text-sm">{children}</span>
    </div>
  )
}

/**
 * WeatherCard - Current conditions and a 3-day forecast for the user's
 * location, from the free Open-Meteo API (no key) and the browser Geolocation
 * API. Shows temperature, feels-like, humidity and wind, then one row per day
 * with an iOS-style bar placing the day's low-high range on the 3-day scale.
 * Handles loading, permission-denied, unsupported and network error states.
 */
export default function WeatherCard() {
  const [forecast, setForecast] = useState(null)
  const [status, setStatus] = useState(() =>
    typeof navigator !== 'undefined' && navigator.geolocation ? 'loading' : 'unsupported'
  )
  const [coords, setCoords] = useState(null)

  // Resolve coordinates via the browser geolocation API
  useEffect(() => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => setStatus('denied'),
      { timeout: 10000, maximumAge: 300000 }
    )
  }, [])

  // Fetch current conditions + 3-day forecast when coordinates are known
  useEffect(() => {
    if (!coords) return
    let cancelled = false

    async function fetchWeather() {
      try {
        const params = new URLSearchParams({
          latitude: coords.lat.toFixed(2),
          longitude: coords.lon.toFixed(2),
          current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
          daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
          forecast_days: '3',
          timezone: 'auto',
        })
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`)
        if (!res.ok) throw new Error('Weather request failed')
        const data = await res.json()
        if (cancelled) return
        setForecast(data)
        setStatus(data.current ? 'ready' : 'error')
      } catch {
        if (!cancelled) setStatus('error')
      }
    }

    fetchWeather()
    return () => {
      cancelled = true
    }
  }, [coords])

  const current = forecast?.current
  const daily = forecast?.daily
  const now = current ? conditionFor(current.weather_code, current.is_day !== 0) : null
  const days = daily?.time?.map((iso, i) => ({
    iso,
    condition: conditionFor(daily.weather_code[i]),
    low: Math.round(daily.temperature_2m_min[i]),
    high: Math.round(daily.temperature_2m_max[i]),
    rain: daily.precipitation_probability_max?.[i],
  }))
  // Shared scale for the range bars: the coldest low to the warmest high.
  const lo = days ? Math.min(...days.map((d) => d.low)) : 0
  const hi = days ? Math.max(...days.map((d) => d.high)) : 1
  const span = Math.max(1, hi - lo)

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 }}
      className="panel rounded-3xl p-5 sm:p-6 flex flex-col"
    >
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Weather</h2>
        <MapPin className="ml-auto w-4 h-4 text-slate-400" aria-hidden="true" />
      </div>

      {status === 'loading' && <Message icon={Loader2}>Fetching weather&hellip;</Message>}
      {status === 'denied' && <Message icon={AlertTriangle}>Location access is disabled. Weather is unavailable.</Message>}
      {status === 'unsupported' && <Message icon={AlertTriangle}>Geolocation is not supported by this browser.</Message>}
      {status === 'error' && <Message icon={AlertTriangle}>Unable to load weather. Please try again later.</Message>}

      {status === 'ready' && current && (
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
          {/* Now */}
          <div className="flex items-center justify-between gap-4 pt-2">
            <div className="min-w-0">
              <div className="text-5xl font-display font-medium tracking-tight text-slate-900 dark:text-white">
                {Math.round(current.temperature_2m)}&deg;
              </div>
              <div className="mt-1.5 text-sm font-medium text-slate-700 dark:text-slate-200">{now.label}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Feels like {Math.round(current.apparent_temperature)}&deg;
              </div>
            </div>
            <motion.span
              animate={{ y: [0, -4, 0] }}
              transition={{ repeat: Infinity, duration: 4, ease: 'easeInOut' }}
              className="shrink-0 text-blue-500 dark:text-blue-400"
            >
              <now.icon strokeWidth={1.5} className="w-14 h-14" />
            </motion.span>
          </div>

          {/* Humidity + wind */}
          <div className="grid grid-cols-2 gap-2 mt-5">
            <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-well">
              <Droplets className="w-4 h-4 shrink-0 text-[#30b0c7]" />
              <div className="min-w-0 leading-tight">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Humidity</p>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{current.relative_humidity_2m}%</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-2xl bg-well">
              <Wind className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <div className="min-w-0 leading-tight">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Wind</p>
                <p className="text-sm font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                  {Math.round(current.wind_speed_10m)} km/h
                </p>
              </div>
            </div>
          </div>

          {/* 3-day forecast */}
          {days && (
            <ul className="mt-4 divide-y divide-line" aria-label="3-day forecast">
              {days.map((day, i) => (
                <li key={day.iso} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="w-11 shrink-0 font-medium text-slate-900 dark:text-white">{dayName(day.iso, i)}</span>
                  <span className="w-12 shrink-0 flex flex-col items-center leading-none" title={day.condition.label}>
                    <day.condition.icon className="w-5 h-5 text-slate-600 dark:text-slate-300" strokeWidth={1.75} />
                    {day.rain > 0 && <span className="mt-0.5 text-[10px] font-semibold text-[#30b0c7]">{day.rain}%</span>}
                  </span>
                  <span className="w-8 shrink-0 text-right tabular-nums text-slate-500 dark:text-slate-400">{day.low}&deg;</span>
                  <span className="relative flex-1 h-1.5 rounded-full bg-ink/10 overflow-hidden" aria-hidden="true">
                    <motion.span
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.15 + i * 0.08 }}
                      style={{ left: `${((day.low - lo) / span) * 100}%`, width: `${((day.high - day.low) / span) * 100}%` }}
                      className="absolute inset-y-0 min-w-[6px] origin-left rounded-full bg-gradient-to-r from-[#5ac8fa] via-[#ffd60a] to-[#ff9f0a]"
                    />
                  </span>
                  <span className="w-8 shrink-0 tabular-nums font-medium text-slate-900 dark:text-white">{day.high}&deg;</span>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      )}
    </motion.div>
  )
}
