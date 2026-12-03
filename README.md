# ConnectoLab · Fly lab

**Where does a fly’s response to an odour begin, and which cells fire next?** Give the virtual fly a fruit odour, then pause after 80 model milliseconds. The left antennal lobe has both amber and teal events. The left lateral horn has only teal ones. You can inspect the voltage of a cell behind those numbers and open a reconstructed connection from that cell.

![A simulated fruit odour trial with the registered fly atlas, and the arena](docs/assets/overview.webp)

*The image shows output from the model and its 3D renderer. The fly, odour plume and lighting are animated.*

**The anatomy comes from anatomical data. All the live spikes are simulated. The fly’s movement is artificial.** The sensory populations, firing-rate settings and steering preferences were chosen in advance. The network calculates which neurons cross threshold. The program uses reconstructed anatomy and generates the activity shown here.

[Publish on GitHub Pages](docs/GITHUB-PAGES.md) · [Read the experiment guide](#try-a-controlled-experiment) · [How the model works](#how-an-event-happens) · [Source and tests](#test-rebuild-or-publish)

## Pick your starting point

| Goal | Open | What you can do |
| --- | --- | --- |
| Explore the brain offline | `docs/index.html` in a browser | Rotate, separate and isolate regions. Run trials, inspect the wired graph and compare paired voltage traces. |
| Follow a guided experiment | `docs/guide.html` | Select a scene to start a matching 80 ms trial. These links reset the simulation. |
| Inspect local reconstructions | `Start Fly Lab.cmd` or `run.py` | Add SWC trees, contact markers and flashes at indexed synapse centroids. |
| Publish this project | [GitHub Pages guide](docs/GITHUB-PAGES.md) | Upload the extracted contents and choose the **main** branch with **/docs** as the Pages folder. |

## Open it on your computer

1. Extract **ConnectoLab_GitHub.zip** to a writable folder. Leave the large FlyWire downloads in their existing folder. There is no need to move, upload or decompress them.
2. Install [Python 3.10 or newer](https://www.python.org/downloads/) if needed. The launcher uses only the standard library. You do not have to install FAFBseg, Node or any Python packages to run it.
3. **Windows** — double-click **Start Fly Lab.cmd**, choose the folder containing your FlyWire files, and keep the terminal open. **macOS or Linux** — open Terminal in this extracted project folder and run the command below with your own data path.
4. The browser opens a local address starting with `http://127.0.0.1:`. If it does not open, copy the exact address printed by the launcher. The initial load reads about 60 MB of bundled assets.
5. Scroll to **Local anatomy files**. Check the skeleton count and choose **Build contact index** once. Allow **5 GB of additional free disk space** in the project folder. This streams about 80 million rows and can take a long time. The simulation and available skeletons work while it runs. Keep the launcher open until you see the indexed row count.
6. Stop the server with **Ctrl+C** when finished. Select the same files next time. A completed index is reused.

```sh
python3 run.py --data "/path/to/your/flywire"
```

Windows command-line alternative

```powershell
py -3 run.py --data "D:\My FlyWire Data"
```

To put the index on a different drive, append `--cache "E:\FlyLabCache"` or an equivalent folder path on your system. Use `--port 8765` for a fixed port or `--no-browser` to open the browser yourself. Without `--data`, the launcher checks a folder called `flywire` beside the script.

**Quick preview** — you can also open [docs/index.html](docs/index.html) directly. The atlas, simulation, graph connections and paired voltage traces work in this mode. The launcher is needed to read local reconstructions and contact files.

## Which files are used?

| File in your data folder | What it adds |
| --- | --- |
| `sk_lod1_783_healed.zip` | SWC reconstructions in micrometres. Circuit opens only the selected cell and its partner. A directory of extracted SWCs named with full root IDs also works. |
| `fafb_v783_princeton_synapse_table.csv.gz` | Predicted pre-site, centre and post-site coordinates, voxel counts and neuropil names. The uncompressed CSV also works. The index enables contact lookup and individual flashes at the mean synaptic positions of matched cells. |

The folder picker checks the selected folder and its `flywire` and `data` subdirectories for these filenames. The program keeps root IDs as strings or exact integers. It restores the common prefix from the Princeton headers and converts nanometres to micrometres. A raw record can describe a self-connection. Sites are stored by directed pair. Searching A → B never silently substitutes B → A.

The 78 registered region surfaces, the positioned graph, annotations, reference trials and saved experiment are bundled. Additional CSVs in the same folder do not change this build’s weights, home-region assignments or sensory selections. The original wheel is unnecessary at runtime. The Python server binds to this computer’s loopback address and serves the viewer plus the requested anatomy. It has no upload step and uses no remote scripts or analytics.

## Try a controlled experiment

1. In **Regional responses**, click **Compare 80 ms** and choose **Fruit odour → Run 80 ms**. This starts from rest with the same seed as the reference trial. It pauses automatically after the 80th update. The table keeps all four reference runs visible.
2. Search for **AL_L**, the left antennal lobe. In this model, 3,622 of its events were forced by the stimulus sampler and 1,450 came from calculated threshold crossings. The first threshold crossing occurred at 6 ms.
3. Select **LH_L**, the left lateral horn. The same run produced 1,231 network spikes and zero forced events here. The first network event occurred at 10 ms. That difference gives you a sequence to investigate. It cannot prove that one region caused a particular spike in another.
4. Switch to **Live**, choose **Network only** and click **Inspect latest spike**. The simulation pauses. Click a point on the voltage trace to inspect that model millisecond. **Step 1 ms** advances both the brain and the arena once. **Resume** continues the run.
5. Choose **Trace wires** for incoming and outgoing graph connections. Choose **Inspect circuit** for the pair viewer. The local launcher automatically loads available reconstructions. Pick **Outgoing** or **Incoming**, select a partner by its synapse count, then click **Load pair**. Click a marker or **Next contact** to view one prediction in detail. **Whole pair** fits the branches again.
6. Try **Light flash** and look at **LA_L** and **ME_L**, then try **Air puff** and look at **SAD** and **AMMC_R**. End with a fresh **Quiet** trial. Selecting **Quiet** in the middle of a live run can leave residual network activity. The matched quiet trial starts at rest.

![Event counts for six selected regions under light, odour and air](docs/assets/comparison.png)

The chart uses the same horizontal scale in all three panels. Read the left lamina across the top row, then the left antennal lobe in the third row. Each label gives the total event count for that region.

### Reproducible results in this build

| First 80 model ms | Forced spikes | Network spikes |
| --- | ---: | ---: |
| Light flash | 5,436 | 2,262 |
| Fruit odour | 5,960 | 10,839 |
| Air puff | 2,799 | 3,718 |
| Quiet from rest | 0 | 0 |

Each row uses one fixed seed, the same initial fly position and a fresh neural state. These are event counts, so a cell can contribute repeatedly. The numbers compare this particular simulation across inputs. They do not measure how strongly real flies respond to each stimulus. Each stimulus uses a different sensory population, input rate and spatial rule.

## Read the three brain views

| View | What the geometry represents | How to read it |
| --- | --- | --- |
| **Atlas** | 78 registered neuropil surfaces from the FAFBseg archive. The surfaces are reference boundaries in FlyWire space. | Select a structure to bring it in front. Use **Isolate**, the side filter, labels, opacity, borders and **Region separation** to look inside. Separation changes the display only. The scale bar disappears while regions are spread apart. |
| **Cells & wires** | 134,128 positioned cells and 3,707,071 directed pairs. Lines join synapse centroids. The estimated envelopes belong to this graph view. | Switch from the sparse overview to **All connections** in **View settings** or trace a single cell. Cyan wires enter the selected cell and amber wires leave it. A straight wire indicates graph connectivity. Its course does not reconstruct the axon. |
| **Circuit** | Online, the viewer plots two aligned voltage histories. Locally, it can draw SWC branch segments with radius-dependent stroke width. Purple marks the presynaptic cell and blue marks its partner. | Local raw predictions add amber centres, pre/post markers and site coordinates. A halo marks a delayed presynaptic event in the model. Contact counts in a raw release can differ from the graph used for simulation. |

### Atlas and dissection

| Separated anatomical groups | Left antennal lobe in isolation |
| --- | --- |
| ![The 78 surfaces separated and rotated](docs/assets/dissection.webp) | ![An isolated antennal lobe in the atlas](docs/assets/isolated.webp) |

Drag to rotate, scroll to zoom and hold Shift while dragging to pan. **Fit** restores the view. Use **View settings** for opacity, hemisphere and anatomical colours. Anatomical group colours are independent of firing.

### Connected cells

| Activity across the graph | Partners of a projection neuron |
| --- | --- |
| ![Graph overview at the end of the odour trial](docs/assets/network.webp) | ![Input and output edges for the selected projection neuron](docs/assets/wires.webp) |

Select a cell or use the type search under **View settings**. The graph uses cyan and amber for wire direction. Spike dots have their own colour key.

### Reproduce this paired trace

![Parallel voltage histories for an olfactory sensory neuron and its projection-neuron partner](docs/assets/pair.webp)

Run the 80 ms odour trial. In **Circuit**, enter `720575940631925096` and choose **Find cell**. Pick **Outgoing** and select `720575940624057853`. The two cells are ORN_VM6v and VM6_adPN. The graph contains 132 contacts for this pair. The presynaptic sign is positive, giving a model weight of **132 × 0.275 = +36.3**. This value contributes to a decaying input after two ticks. It does not represent a measured 36.3 mV jump. Both traces share a time axis. A later spike in the receiving cell could involve many other inputs.

### Local branch and contact view

![Synthetic example of two SWC branches with a contact, followed by a magnified view](docs/assets/contact-example.webp)

*This marker demonstration uses synthetic coordinates. To view reconstructed branches, use your own SWC archive. For a contact close-up, finish indexing the Princeton table.*

**What is missing from a synapse marker?** The Princeton CSV supplies three positions and a detected voxel count. It has no segmented membrane surface, cleft outline or voxel mask. The display uses a size-scaled symbol with a minimum visible radius. Exact microscopic shapes would require additional image or segmentation data. SWCs trace the centres of branches. Some raw contacts can lie off the simplified branch path. The viewer does not draw invented branches to close these gaps.

### What region colours mean

- Each cell contributes all its spikes to the dominant region assigned in the original graph. A neuron can span many regions. The assignment cannot locate the initiation site of an individual spike.
- **Live activity** uses the selected 5, 25, 80 or 160 ms window. Brightness follows a logarithmic scale relative to the busiest region. Amber and teal mix according to event counts. A region can look brighter when other regions become quiet. Read the table for absolute values.
- **Per 100 cells** divides the count by the assigned population, then multiplies by 100. This can exceed 100 when cells fire repeatedly. Tiny populations can dominate this measure. **First** gives elapsed model milliseconds from cue onset. Zero means the onset step itself.
- Twelve positioned cells lack a mapped home region. Their events enter the overall totals. The right cantle, **CAN_R**, has a surface but no assigned cells and displays a dash. Lack of a model response is not evidence that a region has no function.
- The fixed raster covers 160 ms in 28 bands of cell indices. The counters below it cover 25 ms and include both spike types. The spike filter changes the regional display and flashes. It never prevents a neuron from firing.
- The atlas uses anatomical colours only if you choose that mode. The short region descriptions give biological context. They are separate from the model’s response counts.

## How an event happens

**Amber — externally driven.** Each millisecond, a seeded sampler can force spikes in 600 photoreceptors, 614 olfactory neurons or 396 wind/gravity-sensitive cells. A hand-set rate, onset, distance, bearing and exposure alter the probability. A forced input can occur below threshold or during a refractory interval. The light, odour plume and airflow are simplified cues.

**Teal — calculated by the network.** The model sums delayed inputs along directed edges. Each edge uses its synapse count, a transmitter-based sign assumption and a shared weight scale. The membrane update uses a leaky integrate-and-fire model with a 20 ms membrane time constant, a 5 ms synaptic time constant, −52 mV rest and reset, and −45 mV threshold. At 1 ms resolution the configured 1.8 ms delay rounds to two ticks. After an event the next threshold-based firing opportunity is three ticks later. The model has no background drive at rest, fitting to recorded responses or learning rule.

![Whole-network spike raster with sensory and network events](docs/assets/raster.webp)

The raster reads from oldest at left to newest at right. Several cells can contribute to the same row and millisecond.

![Pre-reset voltage samples and simulated threshold spikes in the selected projection neuron](docs/assets/trace.webp)

**The trace** stores the most recent 96 pre-reset samples in 0.1 mV increments. A dot marks an event. The numeric voltage above the chart reflects the current state after any reset. The model represents a spike as an event and reset. It does not compute a biological action-potential waveform, a conduction speed along each branch, release probability or the effect of an individual contact. The glow duration is a visual aid. At 1× the target is 40 model milliseconds per real second. Slow devices can run below this speed.

**The movement controller** reads sensory and direct-partner spike counts. Those signals modulate programmed turns and speeds. The controller knows where the sources are. Approaching light and fruit, turning away from air, baseline wandering, avoiding walls, wing and leg movements all use hand-written rules. The new position influences the next sensory draw. Walking during a silent quiet trial demonstrates the built-in motor rule. Watching the fly approach fruit cannot establish learning or autonomous biological control.

| Follow fly camera | Saved experiment at 120 ms |
| --- | --- |
| ![Simulated fly and fruit odour source](docs/assets/fly.webp) | ![View of the saved T4b run](docs/assets/saved.webp) |

**Saved experiment** plays a separate, previously calculated T4b stimulation. This is simulation playback. The live arena pauses during playback. The original experiment metadata describes a larger input graph and its own spike count.

## Troubleshooting

- **The folder picker did not open.** Use the command line with the exact folder path. If Windows does not recognize Python, check `py -3 --version` or `python --version`.
- **Local anatomy files says static view.** Open the address printed by the launcher. A tab loaded by double-clicking HTML cannot open the Python reader.
- **No skeletons or contacts.** Check the exact archive names, release and folder. Restart after adding files. An individual ID can lack a reconstruction. The circuit picker accepts root IDs present in the bundled positioned graph. The displayed errors distinguish missing trees from zero raw contacts.
- **The index was interrupted.** Restart and click **Build contact index** again. The unfinished pass will start over. Completed data is published only after the full pass. When the source changes, a new cache is used. To reclaim space, stop the launcher and remove only its generated `.fly-lab-cache` directory or use a new cache path.
- **The browser is slow.** Keep the connected overview, lower point brightness, turn off auto-rotation or hide indexed flashes. **All connections** can be expensive. A 2D canvas renderer is available if WebGL is unavailable. The complete SWC archive never loads into browser memory.

## Project files

| Path | Contents |
| --- | --- |
| `docs/index.html`, `docs/guide.html` | Interactive lab and illustrated guide. Both pages use relative asset paths. |
| `docs/assets/connectome-01.js` through `08.js` | Ordered chunks with cell IDs, positions, annotations, connection counts, model parameters, sensory selections and the saved run. |
| `docs/assets/dynamics.js`, `arena.js` | Fixed-step neural simulation, stimulus rules, movement and the 3D scene. |
| `docs/assets/app.js`, `canvas_brain.js` | Controls, WebGL graph rendering and Canvas fallback. |
| `docs/assets/anatomy.js`, `meshes.js` | Surface renderer, circuit geometry and the bundled atlas. |
| `docs/assets/regions.js`, `trials.js`, `pair-traces.js` | Region descriptions, event history, reference counts and paired voltage plots. |
| `docs/assets/style.css`, `guide.css`, image files | Interface styles and visual documentation. |
| `run.py`, `local_data.py`, `Start Fly Lab.cmd` | Loopback server, Python data reader, indexer and Windows startup. |
| `tools/`, `tests/` | Atlas conversion, reference trial generation and verification scripts. |

## Test, rebuild or publish

From the extracted project directory, run the following checks. The Python tests generate small synthetic files. The model test requires Node.js and uses the bundled graph. Neither command needs a network connection.

```sh
python -m unittest discover -s tests -v
node tests/model.cjs
```

The model check verifies each region’s event counts and first-event times against the four reference trials. It then sets every connection weight to zero. All three driven conditions still produced sensory spikes while network spikes fell to zero. This checks the code’s dependence on connectivity. It does not validate the physiological parameters or behaviour.

The viewer, branch reader and contact lookup were tested with representative SWC and CSV fixtures. The full local skeleton ZIP and 80-million-row table were unavailable during development. Confirm the counts and a known connected pair on your computer before relying on the overlay.

- [Local launcher](run.py) and [indexer](local_data.py)
- [Live brain and movement rules](docs/assets/dynamics.js), [atlas and circuit renderer](docs/assets/anatomy.js), [region guide and event log](docs/assets/regions.js), [interface](docs/assets/app.js)
- After intentionally changing the live model, run `node tools/compare.cjs` to recompute reference trials. Rebuild the atlas with `python tools/pack_atlas.py "/path/to/fafbseg-3.2.3-py3-none-any.whl"`.
- [Publish only the static viewer on GitHub Pages](docs/GITHUB-PAGES.md). Never include your anatomy downloads or generated index in a public site.

### Image provenance

The figures use output from the lab’s renderers, with the camera and stimulus specified in the captions. The comparison chart uses the bundled 80 ms reference trials. The contact illustration uses a small synthetic example to explain the marker geometry. No private anatomy files appear in this repository.

## Data and further reading

The graph and saved run come from the supplied ConnectoLab FlyWire FAFB v783 project. The packaged graph omits 60 ambiguous cell identifications from the earlier position matching. Consult [FlyWire’s connectome](https://www.nature.com/articles/s41586-024-07558-y), [the annotation paper](https://www.nature.com/articles/s41586-024-07686-5) and [Codex](https://codex.flywire.ai/) for reconstruction and annotation context.

The registered surface archive is `fafbseg/data/JFRC2NP.surf.fw.zip` from [FAFBseg 3.2.3](https://pypi.org/project/fafbseg/3.2.3/). The [FAFBseg volume documentation](https://fafbseg-py.readthedocs.io/en/latest/_modules/fafbseg/flywire/utils.html#get_neuropil_volumes) describes registration of [JFRC2 neuropil surfaces](https://doi.org/10.5281/zenodo.10567) to FAFB14.1. The conversion preserves the source triangles and expresses vertices in micrometres. The [FAFBseg license](FAFBseg-LICENSE.txt) accompanies the distribution. Original data sources retain their own terms and attribution requirements.

For biological context, see [visual circuits](https://www.nature.com/articles/s41586-024-07939-3), [olfactory pathways](https://elifesciences.org/articles/04577), [antennal mechanosensation](https://pmc.ncbi.nlm.nih.gov/articles/PMC5952606/) and [central-complex connectivity](https://pubmed.ncbi.nlm.nih.gov/34696823/).

## Data licensing and attribution
ConnectoLab uses publicly released FlyWire FAFB v783 connectome data provided by the FlyWire Consortium.
The underlying FlyWire data is licensed under the Creative Commons Attribution-NonCommercial 4.0 International License (CC BY-NC 4.0).
This project processes, filters, aggregates and reformats the original connectivity data for interactive visualization and computational simulation.

Neural activity, stimulus responses and virtual fly behaviour are generated computationally. The original data providers have not endorsed this project.

This project is intended for noncommercial educational and research purposes.
