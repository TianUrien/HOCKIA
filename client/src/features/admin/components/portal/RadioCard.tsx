/** One option of a decision, as a full-width card. */
export function RadioCard({ name, value, checked, onChange, label, detail }: { name: string; value: string; checked: boolean; onChange: () => void; label: string; detail?: string }) {
  return (
    <label className={`flex min-h-[52px] cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 ${checked ? 'border-[#6C2BD9] bg-[#F6F1FE]' : 'border-[#E6E6EB] bg-white'}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-1 h-[18px] w-[18px] flex-none accent-[#6C2BD9]" />
      <span className="min-w-0">
        <span className="block text-[16.5px] font-semibold leading-snug">{label}</span>
        {detail && <span className="mt-0.5 block text-[15px] leading-[1.4] text-[#5B5B66]">{detail}</span>}
      </span>
    </label>
  )
}
