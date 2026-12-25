import React from 'react';

// A Dömetéka-logó mozijegye: ép, ha a film fent van a könyvtárban; a szelvénye letépődik, ha már láttad.
export default function Ticket({ torn = false, className = 'w-9' }) {
  return (
    <svg viewBox="-350 -290 760 580" className={`${className} overflow-visible`} aria-hidden="true">
      <g fill="#8b5cf6">
        <path d="M-330 -230 H160 V230 H-330 V70 a70 70 0 0 0 0 -140 z" />
        <path
          d="M182 -230 H330 V-70 a70 70 0 0 0 0 140 V230 H182 z"
          className="transition-all duration-500 motion-reduce:transition-none"
          style={{ transformOrigin: '182px 230px', transform: torn ? 'translate(50px, 20px) rotate(24deg)' : 'none', opacity: torn ? 0.45 : 1 }}
        />
      </g>
      <path transform="translate(-80 0) scale(.95)" fill="#fff" fillRule="evenodd" d="M-125 -165 h115 a165 165 0 0 1 0 330 h-115 z M-48 -92 h38 a92 92 0 0 1 0 184 h-38 z" />
    </svg>
  );
}
