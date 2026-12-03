# Put ConnectoLab on GitHub and publish the website

Use **ConnectoLab_GitHub.zip** for these steps. Its web directory is named **docs** so GitHub Pages can serve the entire viewer from a branch. The repository also holds the Python launcher, tests, tools and illustrated README. You can publish it with a browser and a GitHub account.

## 1. Extract and check the package

1. Download the ZIP and choose **Extract All**. Enter the extracted folder that contains `README.md`, `run.py`, `Start Fly Lab.cmd`, `docs/`, `tools/` and `tests/`.
2. Double-click `docs/index.html`. Wait for the graph to load. Choose **Visual guide** and try an experiment. The website works offline.
3. Use the fresh extraction for your upload. Keep the 13 GB skeleton ZIP, raw Princeton table and any generated cache in a different folder. The public viewer already has the positioned graph and atlas. The supplied ignore file protects common data paths during Git use. Browser uploads require you to choose the files yourself.

## 2. Create a repository

1. Sign in and open [New repository](https://github.com/new). Choose your account and enter `connectolab-fly-lab` for the name.
2. For a public website on GitHub Free, choose **Public**. Anyone can download the included code, model and atlas from a public repository. Review the source credits and redistribution terms in the README.
3. Leave the automatic README, license and ignore-file options empty. Choose **Create repository**.

## 3. Upload the full project

1. Click **uploading an existing file** in the empty repository. For an existing repository use **Add file → Upload files**.
2. Drag the **contents** of the extracted project folder into the upload area, including the three folders. If your operating system hides `.gitignore`, show hidden files to include it. The site runs with or without the ignore file. The guide, images and data scripts have relative paths, so keep the folder structure intact.
3. Confirm that `README.md` appears at the top level and the web entry appears as `docs/index.html`. A nested path such as `ConnectoLab_GitHub/docs/index.html` will break the Pages configuration below.
4. Enter a message like **Publish ConnectoLab fly brain explorer** and select **Commit changes**. Use the default branch, usually `main`. Check that the images load beneath the file listing and that `docs/assets/` contains all eight numbered connectome scripts.

GitHub’s browser upload supports up to 100 files per upload and 25 MiB per file. The package fits in one upload when extracted. [GitHub file upload documentation](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)

### Optional command line alternative for an empty repository

Open a terminal in the extracted folder. Replace YOUR-USERNAME and change the repository name if you picked another one. Use these commands instead of the browser upload.

```sh
git init -b main
git add .
git status --short
git commit -m "Publish ConnectoLab fly brain explorer"
git remote add origin https://github.com/YOUR-USERNAME/connectolab-fly-lab.git
git push -u origin main
```

Review the file list before committing. When Git asks you to sign in, use GitHub’s normal authentication flow.

## 4. Turn on GitHub Pages

1. Open your repository, then **Settings → Pages**. If you cannot see Settings, use the repository’s overflow menu.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Select **main** and **/docs**. Click **Save**.
4. Open **Actions** and wait for the Pages deployment to complete. Return to **Settings → Pages** and choose **Visit site**.
5. Copy the exact URL shown there. The usual address is `https://YOUR-USERNAME.github.io/connectolab-fly-lab/`. You can add the address to the repository’s **About → Website** field.

[GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 5. Verify and update

- Open **Visual guide → Run the odour trial**. After 80 model ms the simulation pauses with 5,960 driven and 10,839 network events. Open **Circuit** for a paired trace.
- A 404 usually means the publishing branch or directory is wrong. Confirm that `docs/index.html` exists in the selected branch.
- If the controls never start, check the spelling and capitalization of `docs/assets/connectome-01.js` through `connectome-08.js`. The first visit loads about 60 MB. If a browser extension blocks scripts, check the browser console for the specific failure.
- Pages hosts a static website. Run the included Python launcher on your own device for SWC branches and the raw contact index. Your local files stay on that device.
- To publish a change, commit updated files at their existing paths on the publishing branch. Check **Actions** again. A README change updates the repository’s front page. The website uses `docs/index.html`, `docs/guide.html` and their assets.
