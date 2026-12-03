---
name: wise-owl-mascot
description: P2 specification for the interactive Blue Owl (Le Petit Hibou Bleu) SVG mascot in WISE — <= 8KB vector anatomy, 8 functional pedagogical states, pointer pupil tracking (+/-3px), and audio amplitude sync.
---

# WISE Interactive Owl Mascot (P2)

Use `WiseOwlMascot` as an identity anchor and subtle pedagogical status indicator — never as loud confetti or decorative wallpaper.

## Anatomy & Performance Budget
- Vector SVG <= 8 KB with layered groups: `#layer-aura`, `#layer-wing-l`, `#layer-wing-r`, `#layer-body` (`#1E7CF2`), `#layer-eye-rings` (`#F5A623`), `#layer-pupils` (`translate3d` clamped to `±3px`), `#layer-beak`, `#layer-fx`.
- Zero animated `<feGaussianBlur>` and zero WebGL.
- Optional advanced runtime (zero lock-in): author in Glaxnimate, run via `LottieFiles/dotlottie-web` (`MIT`, `DotLottieWorker` Canvas2D off-main-thread), and anchor near Docling PDF quotes via `floating-ui` (`MIT`).

## 8 Official States (`OwlState`)
- `idle`: gentle 3.6s vertical breathing (`±2px`) + blink.
- `reading_pdf`: subtle tilt + cyan scan beam over Docling source excerpt.
- `thinking`: smooth cyan/blue orbital ring rotation.
- `explaining`: twin audio wave bars synced to `--voice-amp`.
- `guiding`: raised wing pointer + amber highlight spark.
- `listening`: concentric SVG pulse rings synced to mic capture.
- `celebrating`: dignified `^ ^` arc eyes + single spring bounce (zero confetti).
- `hint`: gentle `-8deg` tilt + warm amber base cue.
