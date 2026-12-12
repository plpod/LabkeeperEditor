/**
 * GH-345: логотип Яндекса на кнопке входа. Раньше рядом стоял логотип МФТИ,
 * но вход через Яндекс к вузу не относится. Размер прежний, 45 px по высоте,
 * чтобы кнопка не поменяла высоту
 */
export const YandexLogoIcon = () => (
    <svg
        width="45"
        height="45"
        viewBox="22.53 0.35 44.31 44.31"
        fill="none"
        aria-hidden
    >
        <defs>
            <filter
                id="yandex-logo-shadow"
                x="22.53"
                y="0.35"
                width="44.31"
                height="44.31"
                filterUnits="userSpaceOnUse"
                colorInterpolationFilters="sRGB"
            >
                <feDropShadow
                    dx="0"
                    dy="0"
                    stdDeviation="2.77"
                    floodColor="#000"
                    floodOpacity="0.3"
                />
            </filter>
        </defs>
        <rect
            x="28.06"
            y="5.88"
            width="33.23"
            height="33.23"
            rx="16.62"
            fill="white"
            filter="url(#yandex-logo-shadow)"
        />
        <path
            d="M50.5391 32.1923H47.1798V15.7441H45.6797C42.9331 15.7441 41.4964 17.1026 41.4964 19.1299C41.4964 21.4289 42.4894 22.4948 44.5388 23.8533L46.229 24.9819L41.3697 32.1923H37.7568L42.1303 25.7552C39.6161 23.9787 38.2005 22.244 38.2005 19.318C38.2005 15.6605 40.7781 13.1734 45.6586 13.1734H50.5179L50.5391 32.1923Z"
            fill="#FC3F1D"
        />
    </svg>
);
