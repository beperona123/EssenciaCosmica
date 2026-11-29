import React from "react";

// The brand icon as inline SVG markup, for code that needs the SVG element itself (the hero paper
// texture serializes it onto a canvas). Pages use `LogoIcon`, which keeps this markup out of the HTML.

export interface LogoIconSvgProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
}

export function LogoIconSvg({ className = "", ...props }: LogoIconSvgProps) {
  return (
    <svg
      id="Camada_2"
      data-name="Camada 2"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 30.22 30.2"
      className={className}
      {...props}
    >
      <defs>
        <style>
          {`.cls-1 { fill: currentColor; }`}
        </style>
      </defs>
      <g id="Arte_Verso" data-name="Arte Verso">
        <g>
          <g>
            <path className="cls-1" d="m11.21,10.98c1.06-1,2.46-1.55,3.92-1.53-.42.19-.81.45-1.14.77-1.68,1.6-1.75,4.26-.15,5.94s4.26,1.75,5.94.15c.34-.32.62-.69.83-1.1-.05,1.46-.67,2.83-1.73,3.83-2.23,2.12-5.75,2.02-7.86-.2s-2.02-5.75.2-7.86Z"/>
            <g>
              <g id="_Radial_Repeat_" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m14.79,28.97c-.06,0-.11-.05-.1-.11l.1-5.75c0-.06.05-.1.1-.1.06,0,.11.05.1.11l-.1,5.75c0,.06-.05.1-.1.1Z"/>
              </g>
              <g id="_Radial_Repeat_-2" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m9.25,27.69s-.03,0-.04,0c-.05-.02-.07-.09-.05-.14l2.43-5.21c.02-.05.09-.07.14-.05.05.02.07.09.05.14l-2.43,5.21s-.06.06-.09.06Z"/>
              </g>
              <g id="_Radial_Repeat_-3" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m4.71,24.27s-.06-.01-.08-.04c-.04-.04-.03-.11.01-.15l4.34-3.77s.11-.03.15.01c.04.04.03.11-.01.15l-4.34,3.77s-.04.03-.07.03Z"/>
              </g>
              <g id="_Radial_Repeat_-4" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m1.95,19.29s-.09-.03-.1-.07c-.02-.05.01-.11.07-.13l5.5-1.68c.05-.02.11.01.13.07.02.05-.01.11-.07.13l-5.5,1.68s-.02,0-.03,0Z"/>
              </g>
              <g id="_Radial_Repeat_-5" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m7.17,14.33s0,0-.01,0l-5.71-.7c-.06,0-.1-.06-.09-.12,0-.06.06-.1.12-.09l5.71.7c.06,0,.1.06.09.12,0,.05-.05.09-.1.09Z"/>
              </g>
              <g id="_Radial_Repeat_-6" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m8.25,11.21s-.04,0-.05-.01l-4.93-2.97s-.07-.09-.04-.14c.03-.05.09-.07.14-.04l4.93,2.97s.07.09.04.14c-.02.03-.05.05-.09.05Z"/>
              </g>
              <g id="_Radial_Repeat_-7" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m10.5,8.8s-.07-.02-.09-.04l-3.3-4.71s-.02-.11.03-.14c.05-.03.11-.02.14.03l3.3,4.71s.02.11-.03.14c-.02.01-.04.02-.06.02Z"/>
              </g>
              <g id="_Radial_Repeat_-8" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m13.53,7.51s-.09-.03-.1-.08l-1.09-5.65c-.01-.06.03-.11.08-.12.06-.01.11.03.12.08l1.09,5.65c.01.06-.03.11-.08.12,0,0-.01,0-.02,0Z"/>
              </g>
              <g id="_Radial_Repeat_-9" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m16.83,7.57s-.02,0-.02,0c-.06-.01-.09-.07-.08-.12l1.3-5.6c.01-.06.07-.09.12-.08.06.01.09.07.08.12l-1.3,5.6s-.05.08-.1.08Z"/>
              </g>
              <g id="_Radial_Repeat_-10" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m19.81,8.97s-.04,0-.06-.02c-.05-.03-.05-.1-.02-.15l3.46-4.59s.1-.06.15-.02c.05.03.05.1.02.15l-3.46,4.59s-.05.04-.08.04Z"/>
              </g>
              <g id="_Radial_Repeat_-11" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m21.97,11.46s-.07-.02-.09-.05c-.03-.05,0-.11.04-.14l5.03-2.79c.05-.03.11,0,.14.04.03.05,0,.11-.04.14l-5.03,2.79s-.03.01-.05.01Z"/>
              </g>
              <g id="_Radial_Repeat_-12" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m22.94,14.61c-.05,0-.1-.04-.1-.09,0-.06.04-.11.09-.11l5.73-.5c.06,0,.11.04.11.09,0,.06-.04.11-.09.11l-5.73.5s0,0,0,0Z"/>
              </g>
              <g id="_Radial_Repeat_-13" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m27.97,19.76s-.02,0-.03,0l-5.44-1.88c-.05-.02-.08-.08-.06-.13.02-.05.08-.08.13-.06l5.44,1.88c.05.02.08.08.06.13-.01.04-.06.07-.1.07Z"/>
              </g>
              <g id="_Radial_Repeat_-14" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m25.04,24.63s-.05,0-.07-.03l-4.21-3.93s-.04-.1,0-.15c.04-.04.1-.04.15,0l4.21,3.93s.04.1,0,.15c-.02.02-.05.03-.08.03Z"/>
              </g>
              <g id="_Radial_Repeat_-15" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m20.38,27.89s-.08-.02-.1-.06l-2.24-5.3c-.02-.05,0-.11.06-.14.05-.02.11,0,.14.06l2.24,5.3c.02.05,0,.11-.06.14-.01,0-.03,0-.04,0Z"/>
              </g>
            </g>
            <g>
              <g id="_Radial_Repeat_-16" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m18.84,29.91c-.05,0-.1-.04-.12-.09l-1.99-7.65c-.02-.07.02-.13.09-.15.07-.02.13.02.15.09l1.99,7.65c.02.07-.02.13-.09.15-.01,0-.02,0-.03,0Z"/>
              </g>
              <g id="_Radial_Repeat_-17" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m12.58,30.2s-.01,0-.02,0c-.07-.01-.11-.07-.1-.14l1.29-7.8c.01-.07.07-.11.14-.1.07.01.11.07.1.14l-1.29,7.8c0,.06-.06.1-.12.1Z"/>
              </g>
              <g id="_Radial_Repeat_-18" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m6.74,27.91s-.05,0-.07-.02c-.06-.04-.07-.11-.03-.17l4.35-6.6c.04-.06.11-.07.17-.03.06.04.07.11.03.17l-4.35,6.6s-.06.05-.1.05Z"/>
              </g>
              <g id="_Radial_Repeat_-19" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m2.33,23.45s-.08-.02-.1-.06c-.04-.06-.02-.13.04-.17l6.66-4.26c.06-.04.13-.02.17.04.04.06.02.13-.04.17l-6.66,4.26s-.04.02-.07.02Z"/>
              </g>
              <g id="_Radial_Repeat_-20" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m.12,17.57c-.06,0-.11-.04-.12-.1-.01-.07.04-.13.1-.14l7.81-1.18c.07-.01.13.04.14.1.01.07-.04.13-.1.14L.14,17.57s-.01,0-.02,0Z"/>
              </g>
              <g id="_Radial_Repeat_-21" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m8.11,13.41s-.02,0-.03,0L.46,11.31c-.06-.02-.1-.08-.09-.15.02-.06.08-.1.15-.09l7.62,2.1c.06.02.1.08.09.15-.01.05-.06.09-.12.09Z"/>
              </g>
              <g id="_Radial_Repeat_-22" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m9.49,10.76s-.05,0-.08-.03L3.3,5.71c-.05-.04-.06-.12-.02-.17.04-.05.12-.06.17-.02l6.11,5.02c.05.04.06.12.02.17-.02.03-.06.04-.09.04Z"/>
              </g>
              <g id="_Radial_Repeat_-23" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m11.82,8.89s-.09-.02-.11-.07l-3.54-7.07c-.03-.06,0-.13.05-.16.06-.03.13,0,.16.05l3.54,7.07c.03.06,0,.13-.05.16-.02,0-.04.01-.05.01Z"/>
              </g>
              <g id="_Radial_Repeat_-24" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m14.71,8.14c-.06,0-.12-.05-.12-.12l-.36-7.9c0-.07.05-.12.12-.13.07,0,.12.05.13.12l.36,7.9c0,.07-.05.12-.12.13,0,0,0,0,0,0Z"/>
              </g>
              <g id="_Radial_Repeat_-25" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m17.66,8.63s-.03,0-.04,0c-.06-.02-.09-.1-.07-.16l2.88-7.36c.02-.06.1-.09.16-.07.06.02.09.1.07.16l-2.88,7.36s-.06.08-.11.08Z"/>
              </g>
              <g id="_Radial_Repeat_-26" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m20.15,10.27s-.06-.01-.09-.04c-.05-.05-.05-.13,0-.17l5.63-5.55s.13-.05.17,0c.05.05.05.13,0,.17l-5.63,5.55s-.05.04-.09.04Z"/>
              </g>
              <g id="_Radial_Repeat_-27" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m21.76,12.79s-.1-.03-.11-.08c-.02-.06,0-.13.07-.16l7.4-2.78c.06-.02.13,0,.16.07.02.06,0,.13-.07.16l-7.4,2.78s-.03,0-.04,0Z"/>
              </g>
              <g id="_Radial_Repeat_-28" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m30.1,16.21s0,0,0,0l-7.89-.47c-.07,0-.12-.06-.11-.13,0-.07.06-.12.13-.11l7.89.47c.07,0,.12.06.11.13,0,.06-.06.11-.12.11Z"/>
              </g>
              <g id="_Radial_Repeat_-29" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m28.43,22.25s-.04,0-.06-.01l-7.02-3.64c-.06-.03-.08-.1-.05-.16.03-.06.1-.08.16-.05l7.02,3.64c.06.03.08.1.05.16-.02.04-.06.07-.11.07Z"/>
              </g>
              <g id="_Radial_Repeat_-30" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m24.45,27.1s-.07-.02-.1-.05l-4.93-6.18c-.04-.05-.03-.13.02-.17.05-.04.13-.03.17.02l4.93,6.18c.04.05.03.13-.02.17-.02.02-.05.03-.08.03Z"/>
              </g>
            </g>
            <g>
              <g id="_Radial_Repeat_-31" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m16.25,26.48s-.07-.03-.08-.07l-.36-3.33s.03-.08.07-.09c.04,0,.08.03.09.07l.36,3.33s-.03.08-.07.09c0,0,0,0,0,0Z"/>
              </g>
              <g id="_Radial_Repeat_-32" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m11.59,26.01s-.02,0-.02,0c-.04-.01-.06-.06-.05-.1l1.02-3.19s.06-.06.1-.05c.04.01.06.06.05.1l-1.02,3.19s-.04.06-.08.06Z"/>
              </g>
              <g id="_Radial_Repeat_-33" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m7.52,23.68s-.04,0-.05-.02c-.03-.03-.04-.08,0-.11l2.23-2.5s.08-.04.11,0c.03.03.04.08,0,.11l-2.23,2.5s-.04.03-.06.03Z"/>
              </g>
              <g id="_Radial_Repeat_-34" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m4.75,19.89s-.06-.02-.07-.05c-.02-.04,0-.09.04-.1l3.05-1.37s.09,0,.1.04c.02.04,0,.09-.04.1l-3.05,1.37s-.02,0-.03,0Z"/>
              </g>
              <g id="_Radial_Repeat_-35" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m3.76,15.31s-.08-.04-.08-.08c0-.04.04-.08.08-.08h3.35s.08.02.08.07c0,.04-.04.08-.08.08h-3.35s0,.01,0,.01Z"/>
              </g>
              <g id="_Radial_Repeat_-36" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m7.79,12.07s-.02,0-.03,0l-3.06-1.35s-.06-.06-.04-.1c.02-.04.06-.06.1-.04l3.06,1.35s.06.06.04.1c-.01.03-.04.05-.07.05Z"/>
              </g>
              <g id="_Radial_Repeat_-37" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m9.71,9.4s-.04,0-.06-.03l-2.25-2.48s-.03-.08,0-.11c.03-.03.08-.03.11,0l2.25,2.48s.03.08,0,.11c-.02.01-.03.02-.05.02Z"/>
              </g>
              <g id="_Radial_Repeat_-38" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m12.56,7.74s-.06-.02-.08-.05l-1.05-3.18s0-.09.05-.1c.04-.01.09,0,.1.05l1.05,3.18s0,.09-.05.1c0,0-.02,0-.02,0Z"/>
              </g>
              <g id="_Radial_Repeat_-39" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m15.84,7.39s0,0,0,0c-.04,0-.08-.04-.07-.09l.34-3.33s.04-.08.09-.07c.04,0,.08.04.07.09l-.34,3.33s-.04.07-.08.07Z"/>
              </g>
              <g id="_Radial_Repeat_-40" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m18.98,8.39s-.03,0-.04-.01c-.04-.02-.05-.07-.03-.11l1.66-2.9s.07-.05.11-.03c.04.02.05.07.03.11l-1.66,2.9s-.04.04-.07.04Z"/>
              </g>
              <g id="_Radial_Repeat_-41" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m21.44,10.59s-.05-.01-.06-.03c-.03-.04-.02-.08.02-.11l2.7-1.98s.08-.02.11.02c.03.04.02.08-.02.11l-2.7,1.98s-.03.02-.05.02Z"/>
              </g>
              <g id="_Radial_Repeat_-42" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m22.79,13.6s-.07-.03-.08-.06c0-.04.02-.09.06-.09l3.27-.71s.08.02.09.06c0,.04-.02.09-.06.09l-3.27.71s-.01,0-.02,0Z"/>
              </g>
              <g id="_Radial_Repeat_-43" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m26.07,17.58s-.01,0-.02,0l-3.28-.69s-.07-.05-.06-.09c0-.04.05-.07.09-.06l3.28.69s.07.05.06.09c0,.04-.04.06-.08.06Z"/>
              </g>
              <g id="_Radial_Repeat_-44" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m24.18,21.87s-.03,0-.05-.02l-2.71-1.96s-.04-.08-.02-.11c.03-.04.08-.04.11-.02l2.71,1.96s.04.08.02.11c-.02.02-.04.03-.06.03Z"/>
              </g>
              <g id="_Radial_Repeat_-45" data-name="&lt;Radial Repeat&gt;">
                <path className="cls-1" d="m20.71,25.02s-.05-.01-.07-.04l-1.68-2.89s0-.09.03-.11c.04-.02.09,0,.11.03l1.68,2.89s0,.09-.03.11c-.01,0-.03.01-.04.01Z"/>
              </g>
            </g>
          </g>
          <polygon className="cls-1" points="16.81 10.89 17.12 12.91 19.14 13.23 17.12 13.55 16.81 15.56 16.49 13.55 14.47 13.23 16.49 12.91 16.81 10.89"/>
        </g>
      </g>
    </svg>
  );
}
