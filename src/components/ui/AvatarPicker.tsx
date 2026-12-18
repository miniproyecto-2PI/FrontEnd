import { PRESET_AVATARS } from '../../constants/avatars'
import { UserAvatar } from './UserAvatar'

export interface AvatarPickerProps {
  /** ID del catálogo elegido; con una foto propia ningún avatar queda marcado. */
  value: string
  onChange: (id: string) => void
  /** Nombre del grupo de radios (debe ser único en la página). */
  name: string
  legend?: string
  description?: string
  disabled?: boolean
  className?: string
  gridClassName?: string
}

const KEYBOARD_HINT = 'Con el teclado, usa las flechas para cambiar de avatar y Tab para pasar al siguiente campo.'

/**
 * Avatares ilustrados del catálogo: se usan en el registro y en el perfil (E2-12).
 * Es un grupo de radios nativo: Tab entra al grupo y las flechas eligen. Como Tab no recorre cada
 * avatar, la instrucción de teclado se muestra siempre y se lee al entrar al grupo; Enter también elige.
 */
export function AvatarPicker({
  value,
  onChange,
  name,
  legend = 'Avatar de perfil',
  description,
  disabled = false,
  className = 'grid gap-2',
  gridClassName = 'grid grid-cols-3 gap-2 sm:grid-cols-6',
}: AvatarPickerProps) {
  const descriptionId = `${name}-description`
  const hintId = `${name}-keyboard-hint`
  return (
    <fieldset disabled={disabled} className={className} aria-describedby={description ? `${descriptionId} ${hintId}` : hintId}>
      <legend className="mb-2 text-xs font-semibold tracking-wide text-[#102c40]">{legend}</legend>
      {description && <p id={descriptionId} className="-mt-1 mb-1 text-xs text-[#424753]">{description}</p>}
      <p id={hintId} className="-mt-1 mb-1 text-xs text-[#424753]">{KEYBOARD_HINT}</p>
      <div className={gridClassName}>
        {PRESET_AVATARS.slice(0, 6).map(({ id, label }) => (
          <label key={id} className="relative cursor-pointer">
            <input
              className="peer sr-only"
              type="radio"
              name={name}
              value={id}
              checked={value === id}
              onChange={() => onChange(id)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                onChange(id)
              }}
            />
            <span className="flex flex-col items-center gap-1.5 rounded-xl border border-[#dbe7f0] bg-white p-2 text-center
              hover:bg-[#eef6fc] peer-checked:border-[#1f4e79] peer-checked:bg-[#e7f1fb]
              peer-focus-visible:ring-[3px] peer-focus-visible:ring-[#1f4e79] peer-focus-visible:ring-offset-2">
              <UserAvatar avatar={id} className="size-10 sm:size-11" />
              <span className="text-[11px] font-semibold text-[#102c40]">{label.split(' (')[0]}</span>
              {label.includes(' (') && <span className="sr-only">{label.slice(label.indexOf(' ('))}</span>}
            </span>
            {value === id && (
              <span aria-hidden="true" className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-[#1f4e79] text-[10px] text-white">✓</span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
