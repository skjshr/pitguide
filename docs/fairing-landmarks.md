# Daytona 675 R fairing landmarks and evidence limits

Scope: 2014 Daytona 675 R, VIN 564948 onward, public-road trim. Locations below are described relative to adjacent parts because the service and handbook drawings are not dimensioned. They document engagement and sequence; they do not establish exact 3D coordinates.

## Fasteners and locating features by guide motion ID

| Motion ID in side guide | Verified component location and relation | Source / confidence |
|---|---|---|
| `trim`, `lift` | One screw retains each cockpit infill. Lift the panel's rear, pull it rearward to release its front tangs from the rubber grommets behind the headlight. During installation the front locating lug(s) must fully seat in the headlight grommets. The manual drawings show the panel relationship, but not exact 3D coordinates. | 3856909, printed 16.26–16.27. Directly stated. |
| `low` | The lower radiator infill spans the lower fairing region. The service-manual view calls for four scrivets in total and shows the right-side pair; the left-side pair is implied by the four-piece count/left-right assembly. The drawing does not specify release direction. | 3856909, printed 16.27. Count and broad region are supported; individual hole coordinates are not. |
| `high` | The upper radiator infill panel sits on each side of the radiator. The right-hand illustration shows two scrivets on that panel; the chapter describes the upper infill panels in plural. The exact matching of the handbook's coolant-access scrivets to these fasteners is unresolved. | 3856909, printed 16.27; 3854145-JP, printed 92. Diagram count supported for the illustrated side; left-side mirror placement is an inference. |
| `three` | Three fixings per side join the fairing to the cockpit. They lie along the cockpit/fairing interface, not on the handlebar or fork clamps. The figure shows their general relationship, not dimensioned hole positions. | 3856909, printed 16.28–16.29. Count directly stated. |
| `both` | Two screws join the left and right lower fairing halves at their underside seam. Both panels must be supported while removing/refitting them. | 3856909, printed 16.28; 3854145-JP, printed 92–94. Count and shared seam directly shown. |
| `guard` | If fitted, each frame protector has two screws; one protector is on each side in the engine/frame area. The screws belong to the protector, not the engine mount or aftermarket slider. | 3856909, printed 16.28 illustration; 3854145-JP, printed 93–94. Directly shown. |
| `two` | Two frame fixings retain each side fairing. The manual illustration locates one above the engine opening and the other lower/rearward on the black lower portion. The R parts-catalogue item T3330726 is an M6 × 12 screw, four total for both fairings. Exact body-side hole coordinates are not dimensioned. | 3856909, printed 16.28–16.29; VIN 564948+ Triumph parts illustration, item 23. Count/part identity supported; approximate picture placement only. |
| `stud` | One fairing-side stud engages one frame-side rubber grommet per fairing. This is separate from the two cockpit locating lugs/slots. Removal says to detach it and ease the fairing rearward; no outward pry direction or hand placement is specified. | 3856909, printed 16.28–16.29; 3854145-JP, printed 93. Engagement and sequence directly stated; exact pin and grommet coordinates are not. |
| `hook` / `hookin` | Two locating lugs on each fairing engage slots in the cockpit. The handbook calls them two hooks and says to slide the fairing rearward to release them. During installation, align the two locating lugs to the cockpit slots, then slide the fairing forward and align the separate frame stud to its grommet. | 3856909, printed 16.29; 3854145-JP, printed 93. Engagement count and sequence directly stated; fine geometry and release force/direction are not. |
| `indicator` | Each side fairing carries its direction indicator and its harness. The manual says to note the harness route, disconnect the indicator connector(s), then remove the fairing. It does not label connector color, lock-tab orientation, or a precise connector location on the inner face. | 3856909, printed 16.29 and electrical section 17.29. Connection and routing instruction directly stated; connector geometry/location unverified. |
| `reg` | The regulator/rectifier is mounted to the inside of the left fairing only. For left-panel removal, disconnect its two multiplugs from the main harness before disconnecting the indicator and carrying away the fairing. Reconnect both plugs during refit. The figure shows them near the regulator but does not give a measured location or connector orientation. | 3856909, printed 16.28–16.29; electrical section 17.39. Side, count, and order directly stated. Exact plug placement, tabs, and wiring route are not. |

The optional frame protector fasteners have a handbook tightening value of 9 Nm. Fairing-to-cockpit screws are 3 Nm and fairing-to-frame screws 5 Nm. The handbook gives 3 Nm for the lower fairing joining screws. No torque is specified for plastic scrivets. These values apply only to the named joints.

## Coolant-access handbook and workshop-procedure distinction

The handbook's right-side coolant-access procedure lists four scrivet positions attaching the fairing to radiator infill panels and explicitly says the infill panels need not be removed for that task. The workshop manual's full fairing procedure instead removes the radiator infills first: four scrivets for the lower infill plus two for each upper infill panel, eight total. The two books therefore describe different work sequences. The right-side four may be the right-side share of the workshop procedure's eight, but the available drawings do not conclusively establish that they are the same fasteners or identify the handbook set as T3701170. Treating them as an extra, separate four-fastener set is unsupported.

The VIN 564948+ Triumph parts illustration identifies item 13 as screw-type plastic rivet T3701170, eight total, and item 23 as screw M6 × 12 T3330726, four total. The parts illustration supports count and part-number identity, not a dimensioned location diagram or exact release instructions. Use an unscrew-and-withdraw motion only when the installed scrivet is positively identified as T3701170.

## Actual photographs versus diagram evidence

The 2014 dealer right-side photo confirms installed fairing silhouette, visible outer fasteners/indicator, and the relation to engine and fork; it cannot show the hidden fastener backs, inner clips, or connector routing. The loose 2013–2017 inner-trim photos show paired asymmetric molded panels, lips, holes and tabs, but the seller's year/condition are not independently verified and they do not establish VIN-specific installed coordinates. The available side-off workshop photo set is broad and condition/year/VIN uncertain; it supports only general frame/radiator/engine context. No available photograph cleanly documents the exact T3701170 release detail, the free fairing-side stud, or the left regulator plugs at useful close-up scale.

## Audit of current integration

- `vehicles/daytona-675r-2014/procedures.json` defines course order by stable step IDs. The side course removes the right panel before the left; regulator plugs are scoped to the left. Installation reconnects the right indicator first, then the left indicator and two regulator multiplugs before engaging the left fairing. This matches the chapter's side distinction and wiring order.
- The lower/upper infill counts in `src/catalog/side.ts` match the full workshop sequence: four lower and two per upper panel, totaling eight T3701170 per catalog. The guide does not add a second handbook set of four.
- `radiator-infill-upper` cites service-manual 16.27 and parts item 13. The handbook's p.92 belongs to the separate right coolant-access procedure and does not establish the upper-panel count or identify those two upper fasteners as T3701170; the current procedure does not cite p.92 for this step.
- `src/catalog/vehicle.ts` anchor coordinates for `high`, `low`, `three`, `two`, `stud`, `hook`, `indicator`, and `reg` are model-space interaction estimates. Neither the handbook nor service manual gives numerical coordinates. The public viewer should label them as approximate landmarks and must not present them as exact hole centers. The two regulator anchor suffixes A/B are UI identifiers only, not Triumph connector designations.

## Source identifiers checked

- Triumph Service Manual **3856909**, *Daytona 675 & Street Triple all Models*, printed 16.26–16.29, 17.29, and 17.39.
- Triumph Owner's Handbook **3854145-JP**, 2014 Daytona 675 / 675 R, printed 91–94.
- Triumph Technical News **146**, VIN 564948+ applicability checked; it does not modify the side-fairing locations or sequence.
- Triumph Daytona 675 R parts-catalogue illustration for VIN 564948+, radiator-infill item 13 and fairing frame-screw item 23.
