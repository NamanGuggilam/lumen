import { useEffect, useState } from 'react'

export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 17) return 'Good afternoon'
  return 'Good evening'
}

/** Calm empty/new-tab page: a serif greeting and the date. Nothing else. */
export function Greeting({ name }: { name: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(t)
  }, [])
  const date = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const who = name.trim()
  return (
    <div className="greeting">
      <h1 className="greeting-title serif">
        {greetingFor(now.getHours())}
        {who ? `, ${who}` : ''}
      </h1>
      <p className="greeting-date tnum">{date}</p>
    </div>
  )
}
