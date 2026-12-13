"""Pirelli tire envelope and five-spoke cast wheels for Daytona 675R.

This module uses the existing projection-space helpers from chassis.py.
Wheel centers and axle coordinates are unchanged. Dimensions are based on
2014 Daytona 675R fitment (120/70 ZR17 front, 180/55 ZR17 rear); tire/rim
section shapes and casting details are visual approximations, not CAD data.
"""
import math


def wheel(x, d, ring, quad, tri, rod, poly):
    """Emit one tire and cast wheel using chassis helper callbacks.

    Args:
        x: wheel-center X in handbook projection units (rear 260, front 1105).
        d: tire half-width in projection units (rear 55, front 37).
        ring, quad, tri, rod, poly: existing chassis.py mesh emitters.
    """
    yc = 533
    rear = d >= 46

    # Handbook tyre sizes convert through the model's wheelbase projection
    # (845 px ~= 1375 mm). Keep front and rear radii distinct.
    px_per_mm = 845.0 / 1375.0
    rim_r = 215.9 * px_per_mm
    tire_r = ((215.9 + (99.0 if rear else 84.0)) * px_per_mm)
    rim_half = (139.7 if rear else 88.9) * .5 * px_per_mm

    tire = (24, 25, 27)
    sidewall = (19, 20, 22)
    groove = (12, 13, 15)
    wheel_black = (31, 34, 39)
    wheel_edge = (83, 88, 94)
    wheel_shadow = (16, 18, 21)
    stripe = (126, 12, 20)
    steel = (151, 157, 162)
    hub_dark = (42, 46, 51)

    # Rounded motorcycle tire cross-section. The sides bulge near the tread
    # shoulders and taper back to bead seats instead of using a flat slab.
    bead = rim_r + 1.6
    R = tire_r
    profile = [
        (bead, -d*.72), (bead+2, -d*.83), (R-43, -d*.99),
        (R-31, -d*.99), (R-19, -d*.92), (R-9, -d*.76),
        (R-2.5, -d*.48), (R-.7, -d*.22), (R, 0),
        (R-.7, d*.22), (R-2.5, d*.48), (R-9, d*.76),
        (R-19, d*.92), (R-31, d*.99), (R-43, d*.99),
        (bead+2, d*.83), (bead, d*.72),
        (rim_r-1.5, d*.70), (rim_r-1.5, -d*.70),
    ]
    ring(x, yc, 0, profile, tire, 160)

    # Fine sidewall mould lines and bead contours: subdued so they read as
    # rubber relief rather than painted pinstripes.
    for s in (-1, 1):
        ring(x, yc, 0,
             [(R-24, s*d*.955), (R-23.4, s*d*.94),
              (R-23.1, s*d*.90), (R-23.8, s*d*.89)],
             sidewall, 128)
        ring(x, yc, 0,
             [(bead+3.1, s*d*.82), (bead+3.7, s*d*.81),
              (bead+3.7, s*d*.77), (bead+3.0, s*d*.76)],
             groove, 128)

    # Two shallow circumferential grooves sit near the shoulder limits; the
    # SP road tire has a broad mostly-slick center, so no motocross-like blocks.
    for s in (-1, 1):
        w = s * d*.43
        r = R - 18*(.43**2) - .4
        ring(x, yc, 0,
             [(r-.65, w-.9), (r+.15, w-.9),
              (r+.15, w+.9), (r-.65, w+.9)], groove, 160)

    # Shallow alternating diagonal sipes across the road contact crown.
    # Each narrow quad lies slightly below the outer envelope.
    count = 52 if rear else 46
    for i in range(count):
        theta0 = 2*math.pi*(i+.25)/count
        slope = .075 if i % 2 else -.075
        for k in range(4):
            w0 = -d*.35 + d*.175*k
            w1 = w0 + d*.175
            def point(w, side):
                u = w/d
                theta = theta0 + slope*u
                radius = R - 18*u*u + .35
                a = theta + side*.004
                return (x+radius*math.cos(a), yc+radius*math.sin(a), w)
            quad(point(w0,-1), point(w1,-1), point(w1,1), point(w0,1), sidewall)

    # Black alloy rim with a rolled bead seat, recessed drop center and stepped
    # lips. This section is closed and revolves around the existing axle.
    rim_profile = [
        (rim_r-7.2, -rim_half*.83), (rim_r-5.3, -rim_half*.98),
        (rim_r-1.2, -rim_half), (rim_r+2.8, -rim_half*.97),
        (rim_r+5.2, -rim_half*.88), (rim_r+5.5, -rim_half*.78),
        (rim_r+4.0, -rim_half*.70), (rim_r+1.4, -rim_half*.69),
        (rim_r-1.8, -rim_half*.73), (rim_r-3.5, -rim_half*.65),
        (rim_r-3.5, rim_half*.65), (rim_r-1.8, rim_half*.73),
        (rim_r+1.4, rim_half*.69), (rim_r+4.0, rim_half*.70),
        (rim_r+5.5, rim_half*.78), (rim_r+5.2, rim_half*.88),
        (rim_r+2.8, rim_half*.97), (rim_r-1.2, rim_half),
        (rim_r-5.3, rim_half*.98), (rim_r-7.2, rim_half*.83),
    ]
    ring(x, yc, 0, rim_profile, wheel_black, 128)
    # Bright edge catches and the factory-style thin red rim pinstripes.
    for s in (-1, 1):
        ring(x, yc, 0,
             [(rim_r+4.2, s*rim_half*.86),
              (rim_r+5.0, s*rim_half*.86),
              (rim_r+5.0, s*rim_half*.82),
              (rim_r+4.2, s*rim_half*.82)], wheel_edge, 128)
        ring(x,yc,0,[(rim_r+.25,s*(d*.83)),(rim_r+.45,s*(d*.864)),
                       (rim_r+1.65,s*(d*.864)),(rim_r+1.75,s*(d*.83))],stripe,144)
    ring(x, yc, 0,
         [(rim_r-6.8, -rim_half*.68), (rim_r-5.8, -rim_half*.69),
          (rim_r-5.8, rim_half*.69), (rim_r-6.8, rim_half*.68)],
         wheel_shadow, 128)

    # Hub shell, stepped flange and axle collar; discs and brake details are
    # intentionally left to their dedicated Blender assembly.
    rod((x, yc, -d*.92), (x, yc, d*.92), 28, hub_dark, 64, 25)
    for s in (-1, 1):
        rod((x, yc, s*d*.36), (x, yc, s*d*.75), 25, wheel_black, 48, 20)
        rod((x, yc, s*d*.78), (x, yc, s*d*.90), 18, wheel_edge, 32, 15)
        rod((x, yc, s*d*.91), (x, yc, s*d*.97), 12, steel, 24, 10)
        rod((x, yc, s*d*.97), (x, yc, s*d*1.01), 7, wheel_shadow, 20, 5)

    # Five broad cast arms. The loose-wheel reference has straight, unbranched
    # webs that retain their width as they meet the rim. In its 1600 px image,
    # the visible arm at radii 300–400 spans about 62–69 px against an inner
    # rim radius near 510 px (roughly 12–14%). This is a silhouette ratio from
    # one oblique listing photo, not a physical measurement or R/VIN proof.
    # The phase matches the registered comparison photo (clockwise from +x)
    # and is not a fixed OEM feature.
    phase = math.radians(28 if rear else 39)

    def spoke_web(angle, path):
        ca, sa = math.cos(angle), math.sin(angle)

        def rotate(r, t, z):
            return (x+r*ca-t*sa, yc+r*sa+t*ca, z)

        prev = None
        for r, off, width, depth in path:
            row = []
            for k in range(12):
                b = k*math.tau/12
                row.append(rotate(r, off+width*math.cos(b), depth*math.sin(b)))
            if prev:
                for k in range(12):
                    quad(prev[k-1], row[k-1], row[k], prev[k], wheel_black)
            prev = row

    for j in range(5):
        angle = phase+j*math.tau/5
        # A rounded, slightly crowned cast web broadens at the root, holds a
        # near-constant section through the middle, then tapers gently to a
        # single broad tip. The 2D width ratios follow the photographed cast
        # arm more closely than the previous narrow forked ends.
        spoke_web(angle, [
            (18, 0, 7.0, 18), (34, 0, 8.2, 18), (52, 0, 9.2, 16),
            (72, 0, 9.0, 14), (92, 0, 8.2, 12), (108, 0, 7.8, 11),
            (118, 0, 7.5, 10), (127, 0, 7.2, 9),
        ])
    # Small spoke-root reliefs and low-profile cast hub bosses; no drilled
    # brake-disc holes are added here.
    for face in (-1,1):
        # Same phase on both faces.
        for j in range(5):
            a=phase+j*2*math.pi/5
            r=25
            cx=x+r*math.cos(a)
            cy=yc+r*math.sin(a)
            rod((cx,cy,face*d*.70),(cx,cy,face*d*.76),3.2,steel,10)
