# 2014 Daytona 675 R suspension evidence (VIN 564948 onward)

This note records checks against Triumph service literature, the owner's handbook, and Triumph parts-catalogue views. It contains no source PDFs, page images, or Drive URLs. The vehicle under review is the 2014 road-going Daytona 675 R; do not transfer standard-Daytona or Street-Triple dimensions to it.

## Confirmed dimensions and setup data

| Item | Confirmed value | Definition and source |
|---|---:|---|
| Front fork type | Öhlins NIX30, 43 mm upside-down fork | 2013+ Daytona range brochure, Daytona 675 R technical specification. The brochure identifies the fork as 43 mm; the service manual does not state a tube diameter. Do not use 43 mm as the outside diameter of the gold outer slider without a separate dimensional reference. |
| Front wheel travel | 120 mm | 3856909, printed 1.36 and technical-specification section; also the range brochure. This is suspension travel, not fork exposed length. |
| Fork pull-through | 12 mm | 3856909, printed 1.36 and 12.11–12.13. The lip of each outer tube is 12 mm above the upper face of the top yoke. Measure the tube lip, not the top cap. The 4 mm value on the adjacent comparison drawing is for the standard Daytona 675. |
| Fork oil level | 150 mm | 3856909, printed 1.36 and 12.12–12.13: measure from the top edge of the outer tube with the fork fully compressed and the spring removed. Technical News 162 further states spring and spring spacer removed for the revised procedure. Do not confuse this 150 mm air gap with travel or oil volume. |
| Fork dry-fill volume | Not specified by Öhlins | 3856909, printed 1.36 / 12.13. The adjacent 503 cc figure belongs to the standard Daytona 675, not the R. |
| Rear wheel travel | 133 mm | 3856909, printed 1.36, R-only rear suspension data; corroborated by the 2013+ range brochure. This is wheel travel, not shock stroke or free length. |
| Rear unit type | Öhlins TTX36 twin-tube monoshock with piggyback reservoir | 2013+ range brochure and the R-only rear-unit parts-catalogue section. The service-manual exploded view, printed 13.6, confirms a coil spring, threaded preload collar/lock ring, offset cylindrical reservoir, and upper/lower eye or clevis mounting arrangement. No drawing scale or shock length is stated. |

The 43 mm fork label is a manufacturer specification, but the cited factory service text gives no separate inner-stanchion, outer-slider, or seal diameter. Neither the manual illustrations nor parts catalogue are to scale. Do not derive physical diameters, spring length, shock length, ride height, or fork angle from their page artwork.

## Oil specification split by VIN

The base 3856909 manual says “Öhlins fork oil” for the Daytona 675 R, without viscosity, product code, or dry-fill volume. Triumph Technical News 162 revises the fluid specification for Daytona 675 R from VIN 569021: Öhlins suspension fluid 19.0 cSt at 40°C, Öhlins part number 01303-01 (1 litre) or 01309-10 (10 litres). It retains the 150 mm oil level, notes the volume is not specified by Öhlins, and retains the 12 mm pull-through.

Therefore, for the broader VIN 564948+ population, do not state 19.0 cSt as universal. For a bike identified only as VIN 564948 or later but without a full VIN, keep the oil specification VIN-conditional. The source material does not establish whether any additional market-specific or later service bulletin changes apply.

## Front-fork figure observations

- 3856909 printed 12.4 is explicitly titled “Exploded View - Front Fork - Daytona 675 R”. It depicts the inverted fork assemblies, upper caps, springs and spacers, damping components, inner and outer tubes, seal stack, and cast lower fork feet. The figure is explanatory and unscaled.
- Printed 12.19–12.26 diagrams show the R fork's cap/adjustment hardware and internal damper pieces: spring, spring seat, spacer, adjustment rod, valve, damper cylinder, and seals/bushes. These figures support the presence and arrangement of components, not their actual dimensions or exterior contours.
- The service manual (printed 12.3, 12.11, 12.13) distinguishes standard Daytona and R fork protrusion/setup values. In particular, the standard model's 4 mm protrusion and 95 mm oil level must not be used for the R.
- The 2014 handbook, printed 115–116, shows three separate fork-top adjusters: spring preload on both legs, rebound damping on the right leg, and compression damping on the left leg. It directs the user to use a 3 mm hex key for damping adjusters and to count damping clicks from fully clockwise/closed. It gives no numeric front baseline click settings on those pages.

## Rear setup and figure observations

- 3856909 printed 13.6 is titled “Exploded View - Rear Suspension Unit - Daytona 675 R”. It shows the upper clevis and its frame mounting, the shock's upper mounting, side-mounted cylindrical reservoir, adjuster collar/lock ring, coil spring, lower mount, and linkage hardware. The torque table at printed 1.45 distinguishes 52 Nm for the upper clevis-to-frame, 48 Nm for the shock's upper mounting nut and lower mounting bolt, and 48 Nm for the drop-link fixings. Printed 13.12–13.13 confirms the rear-unit installation sequence and load condition; do not infer dimensions or which side of the motorcycle the reservoir faces from the exploded-view orientation.
- The handbook printed 117 gives the R rear damping baseline by rider/load mode. Counts are clicks from fully clockwise/closed: solo circuit 10 rebound / 9 compression; solo standard/sport 16 / 16; solo comfort 20 / 20; two-up 16 / 16. The table footnote explains the click-counting origin. These are recommended settings, not fixed geometry.
- Handbook printed 118 illustrates the preload adjustment tool and recommends position 1 for one rider and position 5 for two riders. Its text explains that increasing preload turns the adjuster clockwise; the chart is a baseline and rider load/preference can require adjustment.
- Handbook printed 116 says to keep front and rear suspension balance appropriate; it warns that poor balance can change handling and impair control. Setup tables are guidance, not a substitute for a qualified suspension technician when a bike's condition or configuration differs.

## Modeling guidance and limits

- Use the confirmed NIX30/TTX36 component identities, asymmetric fork-top controls, gold upside-down fork outer legs, dual fork tubes, and TTX36 piggyback-reservoir/spring/collar silhouette as shape constraints.
- Treat service-manual and parts-catalogue drawings as exploded identification views only. They have no scale and cannot establish fork rake, exposed lengths, shock length, reservoir side, spring rate, tube outside diameters, or precise cast profiles.
- The parts catalogue identifies separate R front-fork and R rear-unit assemblies, but the available image is not a dimensioned engineering drawing. Catalogue naming/part numbers support identity and separation from standard Daytona parts only.
- Current code review note (2026-12-13): `tools/blender/running_gear.py` builds both front fork tops with the same cap stack; the handbook requires visually distinct right rebound and left compression adjusters, with preload at both. It also includes no visible, labeled adjustment screw distinction. The front fork's external 43 mm spec should be used carefully because the manual/parts drawing does not clarify whether a given visible gold shell section corresponds to that diameter.
- Current code review note (2026-12-13): `tools/media/chassis.py` creates a simple rear coil-over and spring but has no explicit TTX36 piggyback reservoir, threaded preload collar/lock ring, or differentiated upper clevis/lower eye. Those visible features have direct support in printed 13.6 and should be included in the next modeling pass. Their exact dimensions and reservoir side remain unconfirmed.

## Source identifiers checked

- Triumph Service Manual **3856909**, *Daytona 675 & Street Triple all Models*: printed 1.35–1.36, 12.3–12.4, 12.11–12.13, 12.19–12.26, 13.5–13.6, 13.12–13.13.
- Triumph Owner's Handbook **3854145-JP**, 2014 Daytona 675/675 R: printed 115–118.
- Triumph **Technical News 162**, Öhlins suspension fluid revision: Daytona 675 R from VIN 569021.
- Triumph Daytona 675 range brochure, 2013+ generation: R suspension specification.
- Triumph dealer parts-catalogue assemblies: “Front Forks & Yokes - Daytona 675R Only” and “Rear Suspension Unit - Daytona 675R Only”.
