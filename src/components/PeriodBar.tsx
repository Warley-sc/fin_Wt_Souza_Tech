import { usePeriod } from '../data/PeriodContext'
import { addMonths, monthOf, monthYear, periodChoices, type PeriodId } from '../lib/period'
import { Drop } from './Drop'

export function PeriodBar() {
  const { period, today, setId, custom, setCustom } = usePeriod()
  const months = Array.from({ length: 24 }, (_, i) => addMonths(monthOf(today), -i)).map((m): [string, string] => [m, monthYear(m)])
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      <div style={{ minWidth: 190 }}>
        <Drop label="Período" value={period.id} options={periodChoices(today)} onPick={(id) => setId(id as PeriodId)} />
      </div>
      {period.id === 'custom' && (
        <>
          <div style={{ minWidth: 190 }}>
            <Drop label="De" value={custom.from} options={months} onPick={(from) => setCustom({ ...custom, from })} />
          </div>
          <div style={{ minWidth: 190 }}>
            <Drop label="Até" value={custom.to} options={months} onPick={(to) => setCustom({ ...custom, to })} />
          </div>
        </>
      )}
    </div>
  )
}
