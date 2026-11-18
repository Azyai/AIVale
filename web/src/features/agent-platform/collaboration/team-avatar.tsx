/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
export function TeamAvatar(props: { tone?: string; className?: string }) {
  return (
    <svg
      viewBox='0 0 80 80'
      fill='none'
      aria-hidden='true'
      className={props.className}
      data-tone={props.tone ?? 'sage'}
    >
      <ellipse
        cx='40'
        cy='72'
        rx='24'
        ry='4'
        fill='currentColor'
        opacity='.1'
      />
      <path
        d='M24 60c0-9 7-15 16-15s16 6 16 15v7H24z'
        className='avatar-body'
      />
      <path
        d='M26 53 17 62M54 53l9 9'
        stroke='currentColor'
        strokeWidth='6'
        strokeLinecap='round'
      />
      <path
        d='M40 12V7'
        stroke='currentColor'
        strokeWidth='3'
        strokeLinecap='round'
      />
      <circle cx='40' cy='6' r='4' className='avatar-body' />
      <rect
        x='16'
        y='14'
        width='48'
        height='37'
        rx='16'
        className='avatar-body'
      />
      <rect
        x='22'
        y='23'
        width='36'
        height='20'
        rx='9'
        className='avatar-face'
      />
      <path
        d='M31 30v5m18-5v5'
        className='avatar-eyes'
        strokeWidth='3.5'
        strokeLinecap='round'
      />
      <path
        d='M36 39q4 3 8 0'
        className='avatar-eyes'
        strokeWidth='1.5'
        strokeLinecap='round'
      />
      <path
        d='M32 67v4m16-4v4'
        stroke='currentColor'
        strokeWidth='5'
        strokeLinecap='round'
      />
    </svg>
  )
}
