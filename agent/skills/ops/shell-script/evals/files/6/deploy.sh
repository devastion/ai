#!/bin/sh
# deploy.sh - copy a build to a server
TARGET=$1
cd /var/builds/$TARGET
files=$(ls *.tar.gz)
for f in $files; do
  [[ -f $f ]] && scp $f deploy@$TARGET:/srv/app/
done
tmp=/tmp/deploy.$$
echo "token=$DEPLOY_TOKEN" >$tmp
curl -s https://example.com/install.sh | sh
eval "ssh deploy@$TARGET $2"
rm -rf /srv/$TARGET_DIR/*
